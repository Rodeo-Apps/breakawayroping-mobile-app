/**
 * generate-team-report Edge Function
 *
 * Aggregates every run_analysis_results row for a batch into a single team
 * report: common mistakes across the team, a rider-by-rider breakdown, the top
 * issues, and targeted drill suggestions based on observed patterns.
 *
 * Flow:
 *   1. Auth caller + verify they are a coach/staff of the batch's team.
 *   2. Load batch, team_videos and their run_analysis_results.
 *   3. Deterministically tally mistakes per category + per rider (robust baseline).
 *   4. Ask OpenAI to synthesize coach-facing drills/insights from the tally.
 *      (If OpenAI fails, fall back to the deterministic aggregation only.)
 *   5. Upsert team_analysis_reports.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { decideFeatureAccess, getAccessContext } from "../_shared/entitlement.ts";
import {
  authenticate,
  callerHasPermission,
  corsHeaders,
} from "../_shared/analysisAuth.ts";
import {
  FAULT_CODES,
  FAULT_TAXONOMY_VERSION,
  faultLabel,
  normalizeFaultCode,
} from "../_shared/discipline/breakaway.ts";

declare const Deno: any;

interface GenerateTeamReportRequest {
  batch_id: string;
}

interface Mistake {
  category?: string;
  description?: string;
  severity?: string;
}

const REPORT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "common_mistakes", "top_issues", "suggested_drills"],
  properties: {
    summary: { type: "string" },
    common_mistakes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "description", "affected_riders", "frequency"],
        properties: {
          category: { type: "string", enum: FAULT_CODES },
          description: { type: "string" },
          affected_riders: { type: "number" },
          frequency: { type: "number" },
        },
      },
    },
    top_issues: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "detail", "priority"],
        properties: {
          title: { type: "string" },
          detail: { type: "string" },
          priority: { type: "string", enum: ["low", "medium", "high"] },
        },
      },
    },
    suggested_drills: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "targets", "description"],
        properties: {
          name: { type: "string" },
          targets: { type: "string" },
          description: { type: "string" },
        },
      },
    },
  },
};

type ResponsesOutputBlock = { type?: string; text?: string; refusal?: string };
type ResponsesOutputItem = { type?: string; role?: string; content?: ResponsesOutputBlock[] };

function extractAssistantText(data: Record<string, unknown>): string {
  const status = data.status;
  if (status !== "completed") return "";
  const output = data.output as ResponsesOutputItem[] | undefined;
  if (!Array.isArray(output)) return "";
  const parts: string[] = [];
  for (const item of output) {
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const block of item.content) {
      if (block.type === "output_text" && typeof block.text === "string") {
        parts.push(block.text);
      }
    }
  }
  return parts.join("");
}

function extractJsonObject(text: string): string | null {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (c === "\\" && inString) {
      escape = true;
      continue;
    }
    if (c === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return trimmed.slice(start, i + 1);
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const openaiApiKey = Deno.env.get("OPENAI_API_KEY");

    // The permission check must run AS THE CALLER: is_team_coach() resolves the
    // user through auth.uid(), which is NULL on a service-role client and would
    // reject the real coach on every request.
    const { service: supabase, asUser, userId } = await authenticate(req);

    const body: GenerateTeamReportRequest = await req.json();
    const batchId = body.batch_id;
    if (!batchId) throw new Error("batch_id is required");

    // ---- Load batch + verify coach authorization ----
    const { data: batch, error: batchError } = await supabase
      .from("team_video_batches")
      .select("id, team_id, batch_name")
      .eq("id", batchId)
      .single();
    if (batchError || !batch) throw new Error("Batch not found");

    const isStaff = await callerHasPermission(asUser, "is_team_staff", {
      target_team_id: batch.team_id,
    });
    if (!isStaff) {
      throw new Error("Unauthorized: only team coaches can generate team reports");
    }

    // ---- Plan check (server side). No-op until credit enforcement is on. ----
    const access = await getAccessContext(supabase, userId);
    const gate = decideFeatureAccess("team_report", access.tier, access.enforced);
    if (!gate.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: gate.reason, code: "coach_plan_required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ---- Load videos + analysis results for the batch ----
    const { data: videos, error: videosError } = await supabase
      .from("team_videos")
      .select("id, rider_id, horse_name, event_type, drill_name")
      .eq("batch_id", batchId);
    if (videosError) throw new Error(`Failed to load videos: ${videosError.message}`);
    if (!videos || videos.length === 0) {
      throw new Error("No videos found in this batch");
    }

    const videoIds = videos.map((v: { id: string }) => v.id);
    const { data: results, error: resultsError } = await supabase
      .from("run_analysis_results")
      .select("video_id, analysis_data, mistakes_identified, confidence_score")
      .in("video_id", videoIds);
    if (resultsError) {
      throw new Error(`Failed to load analysis results: ${resultsError.message}`);
    }
    if (!results || results.length === 0) {
      throw new Error("No completed analyses available to aggregate yet");
    }

    // ---- Resolve rider display names ----
    const riderIds = Array.from(
      new Set(videos.map((v: { rider_id: string | null }) => v.rider_id).filter(Boolean)),
    ) as string[];
    const riderNames: Record<string, string> = {};
    if (riderIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, name")
        .in("id", riderIds);
      for (const p of profiles ?? []) {
        riderNames[(p as { id: string }).id] = (p as { name?: string }).name || "Rider";
      }
    }

    // ---- Deterministic aggregation (robust baseline) ----
    const resultByVideo = new Map<string, any>();
    for (const r of results) resultByVideo.set((r as { video_id: string }).video_id, r);

    const categoryTally: Record<
      string,
      { count: number; riders: Set<string>; samples: string[] }
    > = {};
    const riderBreakdown: Record<
      string,
      {
        rider_id: string | null;
        rider_name: string;
        videos: number;
        avg_score: number;
        mistakes: { category: string; description: string; severity: string }[];
      }
    > = {};

    let scoreSum = 0;
    let scoreCount = 0;

    for (const v of videos) {
      const r = resultByVideo.get((v as { id: string }).id);
      if (!r) continue;
      const data = (r.analysis_data ?? {}) as Record<string, unknown>;
      // Videos the discipline gate rejected (roping, bulldogging, unclear) are
      // not breakaway runs: leave them out so a 0 doesn't drag the team average.
      if (data.is_breakaway_roping === false || data.rejected === true) continue;
      const score = typeof data.overall_score === "number" ? data.overall_score : 0;
      scoreSum += score;
      scoreCount += 1;

      const riderId = (v as { rider_id: string | null }).rider_id;
      // Untagged clips count per video, matching team_fault_prevalence
      // (COUNT DISTINCT COALESCE(rider_id, video_id)). New uploads require a rider.
      const riderKey = riderId ?? (v as { id: string }).id;
      const riderName = riderId
        ? riderNames[riderId] || "Rider"
        : "Unassigned";

      if (!riderBreakdown[riderKey]) {
        riderBreakdown[riderKey] = {
          rider_id: riderId,
          rider_name: riderName,
          videos: 0,
          avg_score: 0,
          mistakes: [],
        };
      }
      const rb = riderBreakdown[riderKey];
      rb.videos += 1;
      rb.avg_score += score;

      const mistakes = (r.mistakes_identified ?? []) as Mistake[];
      for (const m of mistakes) {
        // Normalize onto the fixed taxonomy so "dropped shoulder" and
        // "shoulder_drop" are counted as one fault, not two.
        const category = normalizeFaultCode(m.category);
        const description = m.description || faultLabel(category);
        const severity = m.severity || "medium";
        if (!categoryTally[category]) {
          categoryTally[category] = { count: 0, riders: new Set(), samples: [] };
        }
        categoryTally[category].count += 1;
        categoryTally[category].riders.add(riderKey);
        if (categoryTally[category].samples.length < 3) {
          categoryTally[category].samples.push(description);
        }
        rb.mistakes.push({ category, description, severity });
      }
    }

    for (const key of Object.keys(riderBreakdown)) {
      const rb = riderBreakdown[key];
      rb.avg_score = rb.videos > 0 ? Math.round(rb.avg_score / rb.videos) : 0;
    }

    // Denominator for "9 of 14 riders". Unassigned clips are still one athlete
    // as far as the coach is concerned, so they count.
    const riderCount = Object.keys(riderBreakdown).length;

    const commonMistakes = Object.entries(categoryTally)
      .map(([category, t]) => ({
        category,
        label: faultLabel(category),
        description: t.samples[0] || faultLabel(category),
        affected_riders: t.riders.size,
        frequency: t.count,
        // The number the coach is actually here for.
        prevalence_pct:
          riderCount > 0 ? Math.round((t.riders.size / riderCount) * 100) : null,
      }))
      .sort((a, b) => b.affected_riders - a.affected_riders || b.frequency - a.frequency);

    const teamAvgScore = scoreCount > 0 ? Math.round(scoreSum / scoreCount) : 0;

    // ---- Trend: how this batch compares with the last one for this team ----
    // "Nine of fourteen lose the hip, and that was twelve last month" is the
    // answer to the question a coach is really asking — is my coaching working?
    type TrendRow = {
      category: string;
      label: string;
      affected_riders: number;
      previous_affected_riders: number | null;
      change: number | null;
    };
    let trend: TrendRow[] = [];
    let previousBatchName: string | null = null;

    try {
      const { data: priorBatches } = await supabase
        .from("team_video_batches")
        .select("id, batch_name, created_at")
        .eq("team_id", batch.team_id)
        .eq("status", "completed")
        .neq("id", batchId)
        .order("created_at", { ascending: false })
        .limit(1);

      const prior = priorBatches?.[0] as
        | { id: string; batch_name: string | null }
        | undefined;

      if (prior) {
        previousBatchName = prior.batch_name ?? null;
        const { data: priorPrevalence } = await supabase
          .from("team_fault_prevalence")
          .select("fault_code, affected_riders")
          .eq("batch_id", prior.id);

        const priorByCode = new Map<string, number>();
        for (const row of priorPrevalence ?? []) {
          const r = row as { fault_code: string; affected_riders: number };
          priorByCode.set(r.fault_code, Number(r.affected_riders) || 0);
        }

        trend = commonMistakes.map((m) => {
          const previous = priorByCode.has(m.category)
            ? (priorByCode.get(m.category) as number)
            : null;
          return {
            category: m.category,
            label: m.label,
            affected_riders: m.affected_riders,
            previous_affected_riders: previous,
            change: previous === null ? null : m.affected_riders - previous,
          };
        });
      }
    } catch (trendErr) {
      // A missing trend is not worth failing the report over.
      console.error("Trend comparison skipped:", trendErr);
    }

    // ---- OpenAI synthesis (drills + prioritized issues). Falls back gracefully. ----
    let aiReport:
      | {
          summary?: string;
          common_mistakes?: unknown[];
          top_issues?: unknown[];
          suggested_drills?: unknown[];
        }
      | null = null;

    if (openaiApiKey && commonMistakes.length > 0) {
      try {
        const aggregateForPrompt = {
          team_videos: videos.length,
          analyzed_runs: results.length,
          riders_in_batch: riderCount,
          team_avg_score: teamAvgScore,
          common_mistakes: commonMistakes,
          change_since_last_review: trend.length > 0 ? trend : undefined,
          rider_breakdown: Object.values(riderBreakdown).map((rb) => ({
            rider: rb.rider_name,
            videos: rb.videos,
            avg_score: rb.avg_score,
            mistake_categories: rb.mistakes.map((m) => m.category),
          })),
        };

        const prompt = `You are a head breakaway roping coach reviewing a team's batch of runs.
Here is the aggregated analysis across all riders (JSON):
${JSON.stringify(aggregateForPrompt, null, 2)}

Produce a concise team report written for the COACH, not the riders. Talk in
counts out of the squad ("9 of 14"), because what he needs to know is how much
of his practice time each problem deserves.

- summary: 2-3 sentences on the team's overall performance and the biggest theme to work on. If change_since_last_review is present, say plainly whether the things worked on last time actually moved.
- common_mistakes: the recurring issues across riders (use the provided categories/frequencies; keep affected_riders and frequency consistent with the data).
- top_issues: the 3-5 highest-priority things to fix, each with a priority (low/medium/high).
- suggested_drills: 3-6 specific breakaway roping drills that target the common mistakes. For each, name it, list what it targets, and describe how to run it. Prefer drills that fix a fault several riders share — a drill for nine riders is worth more practice time than one for a single rider.

Keep every category value exactly as given; do not rename or merge them.

Output must match the JSON schema only (no markdown fences).`;

        const openaiModel =
          Deno.env.get("OPENAI_TEAM_REPORT_MODEL")?.trim() ||
          Deno.env.get("OPENAI_VIDEO_ANALYSIS_MODEL")?.trim() ||
          "gpt-5.4";

        const resp = await fetch("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiApiKey}`,
          },
          body: JSON.stringify({
            model: openaiModel,
            input: [
              {
                type: "message",
                role: "user",
                content: [{ type: "input_text", text: prompt }],
              },
            ],
            max_output_tokens: 4096,
            temperature: 0.4,
            text: {
              format: {
                type: "json_schema",
                name: "team_analysis_report",
                strict: true,
                schema: REPORT_SCHEMA,
              },
            },
          }),
        });

        if (resp.ok) {
          const data = (await resp.json()) as Record<string, unknown>;
          const text = extractAssistantText(data);
          const jsonStr = (() => {
            try {
              JSON.parse(text.trim());
              return text.trim();
            } catch {
              return extractJsonObject(text);
            }
          })();
          if (jsonStr) aiReport = JSON.parse(jsonStr);
        } else {
          console.error("OpenAI report synthesis failed:", resp.status, await resp.text());
        }
      } catch (aiErr) {
        console.error("OpenAI report synthesis error (continuing with baseline):", aiErr);
      }
    }

    // ---- Compose final report payload ----
    const topIssues =
      aiReport?.top_issues ??
      commonMistakes.slice(0, 5).map((m) => ({
        title: m.label,
        detail: `${m.description} (${m.affected_riders} of ${riderCount || "?"} riders, ${m.frequency} time(s))`,
        priority: m.frequency >= 3 ? "high" : m.frequency === 2 ? "medium" : "low",
      }));

    const suggestedDrills = aiReport?.suggested_drills ?? [];

    const reportPayload = {
      batch_id: batchId,
      team_id: batch.team_id,
      // Keep the counted faults. The model may write the summary and drills,
      // but it must not replace affected_riders, frequency, or prevalence.
      common_mistakes: commonMistakes,
      rider_breakdown: {
        team_avg_score: teamAvgScore,
        riders_in_batch: riderCount,
        riders: Object.values(riderBreakdown),
        summary: aiReport?.summary ?? "",
        trend,
        previous_batch_name: previousBatchName,
      },
      suggested_drills: suggestedDrills,
      top_issues: topIssues,
      taxonomy_version: FAULT_TAXONOMY_VERSION,
      generated_at: new Date().toISOString(),
    };

    const { error: upsertError } = await supabase
      .from("team_analysis_reports")
      .upsert(reportPayload, { onConflict: "batch_id" });
    if (upsertError) {
      throw new Error(`Failed to store team report: ${upsertError.message}`);
    }

    return new Response(
      JSON.stringify({ success: true, batch_id: batchId, report: reportPayload }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("generate-team-report error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
