/**
 * analyze-team-video Edge Function
 *
 * Analyzes one team video (a `team_videos` row) with OpenAI Vision. The client
 * extracts key frames, uploads them, and passes their URLs or storage paths.
 *
 * OpenAI's Vision API accepts IMAGES only, never video files — frames must be
 * extracted client-side.
 *
 * Flow:
 *   1. Authenticate, then check is_team_staff AS THE CALLER (not as the service
 *      role, whose auth.uid() is NULL and would reject everyone).
 *   2. Load the team_videos row and its batch.
 *   3. Mark video + batch processing.
 *   4. Sign the frame URLs — the media buckets are private since 098.
 *   5. Call the model, constrained to the fixed fault taxonomy (099).
 *   6. Upsert run_analysis_results, mark completed, advance batch progress.
 *
 * Credits (migration 123): one analysis is taken from the team's monthly pool
 * before the model call and refunded on gate rejection or failure. Nothing is
 * blocked while analysis_credit_settings.enforcement_enabled is false.
 *
 * Engine switch (AI_TEAM_VIDEO_ENGINE, see _shared/teamEngine.ts): `frames`
 * (default, the path above), `gemini` (the stored team video, up to 120 s, goes
 * to Gemini as real video; frames are the fallback on ANY Gemini problem) or
 * `both` (both run, both stored in analysis_engine_comparisons with
 * team_video_id, the frames result is saved for the team). Frames are still
 * required in every request so the fallback is always possible.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  authenticate,
  callerHasPermission,
  corsHeaders,
  signAll,
  type SupabaseClient,
} from "../_shared/analysisAuth.ts";
import {
  APP_KEY,
  evaluateBreakawayEvidence,
  FAULT_CODES,
  FAULT_TAXONOMY_VERSION,
  faultTaxonomyPrompt,
  normalizeFaultCode,
  PHASES,
  rejectionMessage,
  ROLE_LINE,
  RUN_OUTCOME_SCHEMA,
} from "../_shared/discipline/breakaway.ts";
import {
  DISCIPLINE_CHECK_PROMPT,
  DISCIPLINE_CHECK_SCHEMA,
  evaluateDisciplineCheckFor,
} from "../_shared/disciplineGate.ts";
import { publicErrorMessage } from "../_shared/publicError.ts";
import {
  CreditCheckUnavailableError,
  noCreditsBody,
  refundCredit,
  spendCredit,
} from "../_shared/entitlement.ts";
import { planEngineRun } from "../_shared/engine.ts";
import {
  geminiConfigFromEnv,
  runGeminiVideoAnalysis,
  videoMimeFromPath,
} from "../_shared/gemini.ts";
import {
  buildTeamComparisonRow,
  fetchVideoBytesCapped,
  TEAM_MAX_CLIP_MS,
  TEAM_VIDEOS_BUCKET,
  teamClipWindow,
  teamEngineConfigFromEnv,
  teamVideoObjectPath,
} from "../_shared/teamEngine.ts";

declare const Deno: any;

const FRAMES_BUCKET = "video-frames";

interface AnalyzeTeamVideoRequest {
  video_id: string;
  /** Frame image URLs or `video-frames` object paths, in time order. */
  frame_urls?: string[];
  /** Millisecond offset of each frame (same length as frame_urls when given). */
  frame_times_ms?: number[];
  video_duration_ms?: number | null;
  /** Optional [start, end] ms for the run phases, when known. */
  phase_windows_ms?: Array<[number, number]>;
}

const TEAM_VIDEO_ANALYSIS_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  // discipline_check FIRST: evidence before any score.
  required: [
    "discipline_check",
    "is_breakaway_roping",
    "confidence",
    "overall_score",
    "summary",
    "run_outcome",
    "mistakes",
    "strengths",
    "timestamps",
  ],
  properties: {
    discipline_check: DISCIPLINE_CHECK_SCHEMA,
    is_breakaway_roping: { type: "boolean" },
    confidence: { type: "number" },
    overall_score: { type: "number" },
    summary: { type: "string" },
    run_outcome: RUN_OUTCOME_SCHEMA,
    mistakes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "description", "severity", "phase", "confidence"],
        properties: {
          // Closed list: prevalence counts are only meaningful if every run
          // names the same fault the same way.
          category: { type: "string", enum: FAULT_CODES },
          description: { type: "string" },
          severity: { type: "string", enum: ["low", "medium", "high"] },
          phase: { anyOf: [{ type: "string", enum: [...PHASES] }, { type: "null" }] },
          confidence: { type: "number" },
        },
      },
    },
    strengths: { type: "array", items: { type: "string" } },
    timestamps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["time", "label", "type"],
        properties: {
          time: { type: "string" },
          label: { type: "string" },
          type: { type: "string", enum: ["good", "mistake"] },
        },
      },
    },
  },
};

type ResponsesOutputBlock = { type?: string; text?: string; refusal?: string };
type ResponsesOutputItem = {
  type?: string;
  role?: string;
  content?: ResponsesOutputBlock[];
};

function extractAssistantText(data: Record<string, unknown>): string {
  const topError = data.error as { message?: string } | undefined;
  if (topError && typeof topError.message === "string") {
    throw new Error(`OpenAI response error: ${topError.message}`);
  }
  const status = data.status;
  if (status === "failed") throw new Error("OpenAI response status failed");
  if (status !== "completed") {
    const incomplete = data.incomplete_details as { reason?: string } | undefined;
    const reason = incomplete?.reason ? ` reason=${incomplete.reason}` : "";
    throw new Error(`OpenAI response not completed (status=${String(status)}${reason})`);
  }
  const output = data.output as ResponsesOutputItem[] | undefined;
  if (!Array.isArray(output)) throw new Error("OpenAI response missing output array");

  const parts: string[] = [];
  for (const item of output) {
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    if (item.role != null && item.role !== "assistant") continue;
    for (const block of item.content) {
      if (block.type === "output_text" && typeof block.text === "string") {
        parts.push(block.text);
      }
      if (typeof block.refusal === "string" && block.refusal.length > 0) {
        throw new Error(`OpenAI content refusal: ${block.refusal.slice(0, 300)}`);
      }
    }
  }
  return parts.join("");
}

/** First balanced `{ ... }` by brace depth (ignores braces inside strings). */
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

/** Raw model text -> analysis object (same checks for every engine). */
function parseTeamAnalysisText(text: string, engine: "frames" | "gemini"): Record<string, unknown> {
  const source = engine === "gemini" ? "Gemini" : "OpenAI";
  if (!text) throw new Error(`No analysis returned from ${source}`);
  const trimmed = text.trim();
  let jsonStr: string | null = null;
  try {
    JSON.parse(trimmed);
    jsonStr = trimmed;
  } catch {
    jsonStr = extractJsonObject(trimmed);
  }
  if (!jsonStr) {
    throw new Error(`${source} did not return valid JSON: ` + text.slice(0, 200));
  }
  const analysisData = JSON.parse(jsonStr) as Record<string, unknown>;
  if (!("overall_score" in analysisData) || !("summary" in analysisData)) {
    throw new Error("AI analysis response was incomplete or invalid.");
  }
  return analysisData;
}

/**
 * Fault-code normalization + discipline gate. Pure (no refunds, no writes) so
 * the comparison copy in `both` mode gets exactly the same treatment.
 */
function finalizeTeamAnalysis(analysisData: Record<string, unknown>) {
  // Belt and braces: the schema enum should guarantee this, but a stray
  // category would silently fragment every prevalence count downstream.
  const mistakes = (Array.isArray(analysisData.mistakes) ? analysisData.mistakes : [])
    .map((m) => {
      const row = (m ?? {}) as Record<string, unknown>;
      return { ...row, category: normalizeFaultCode(row.category) };
    });
  analysisData.mistakes = mistakes;

  // Discipline gate (same fixed rules as analyze-video).
  const gate = evaluateDisciplineCheckFor(analysisData.discipline_check, evaluateBreakawayEvidence, rejectionMessage);
  analysisData.analysis_version = "v2-discipline-gate";
  analysisData.discipline = APP_KEY;
  analysisData.detected_event = gate.detected_event;
  analysisData.rejected = !gate.accepted;
  analysisData.gate_reasons = gate.reasons;
  if (!gate.accepted) {
    Object.assign(analysisData, {
      is_breakaway_roping: false,
      overall_score: 0,
      summary: gate.message,
      mistakes: [],
      strengths: [],
      timestamps: [],
    });
  } else {
    analysisData.is_breakaway_roping = true;
  }
  return { analysisData, gate };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function formatMsAsClock(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Recompute batch.processed_videos from team_videos and flip the batch status
 * when every video has reached a terminal state.
 */
async function refreshBatchProgress(
  supabase: SupabaseClient,
  batchId: string,
): Promise<void> {
  const { data: videos, error } = await supabase
    .from("team_videos")
    .select("status")
    .eq("batch_id", batchId);

  if (error || !videos) {
    console.error("refreshBatchProgress: failed to load videos", error);
    return;
  }

  const rows = videos as Array<{ status: string }>;
  const total = rows.length;
  const terminal = rows.filter(
    (v) => v.status === "completed" || v.status === "failed",
  ).length;
  const allDone = total > 0 && terminal === total;
  const anyCompleted = rows.some((v) => v.status === "completed");

  // A batch with at least one usable result is still worth a report.
  const status = allDone ? (anyCompleted ? "completed" : "failed") : "processing";

  await supabase
    .from("team_video_batches")
    .update({ processed_videos: terminal, total_videos: total, status })
    .eq("id", batchId);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  let videoId: string | undefined;
  let batchId: string | undefined;
  let serviceRef: SupabaseClient | undefined;
  let creditLedgerId: string | null = null;

  try {
    const openaiApiKey = Deno.env.get("OPENAI_API_KEY");
    if (!openaiApiKey) {
      throw new Error("OPENAI_API_KEY environment variable is not set");
    }

    const { userId, service, asUser } = await authenticate(req);
    serviceRef = service;

    const body: AnalyzeTeamVideoRequest = await req.json();
    const { frame_urls, frame_times_ms, video_duration_ms, phase_windows_ms } = body;
    videoId = body.video_id;
    if (!videoId) throw new Error("video_id is required");

    const { data: video, error: videoError } = await service
      .from("team_videos")
      .select(
        "id, batch_id, team_id, rider_id, video_url, horse_name, event_type, drill_name, frame_paths",
      )
      .eq("id", videoId)
      .single();
    if (videoError || !video) throw new Error("Team video record not found");
    batchId = video.batch_id as string;

    const storedFrames = Array.isArray(video.frame_paths)
      ? (video.frame_paths as string[]).filter(Boolean)
      : [];
    const rawFrames = Array.isArray(frame_urls) && frame_urls.filter(Boolean).length > 0
      ? frame_urls.filter(Boolean)
      : storedFrames;
    if (rawFrames.length === 0) {
      throw new Error(
        "No video frames provided. The app must extract key frames before analysis.",
      );
    }

    const isStaff = await callerHasPermission(asUser, "is_team_staff", {
      target_team_id: video.team_id,
    });
    if (!isStaff) {
      throw new Error("Unauthorized: only team coaches/staff can run team analysis");
    }

    // ---- Team analysis pool: spend before the model call ----
    const spend = await spendCredit(service, {
      userId,
      feature: "team_run",
      analysisRef: videoId,
      teamId: (video as { team_id: string }).team_id,
    });
    if (!spend.allowed) {
      console.log("analyze-team-video blocked: team pool empty", { video: videoId });
      videoId = undefined; // leave the video as it was so it can be analyzed next period
      return new Response(JSON.stringify(noCreditsBody(spend, true)), {
        status: 402,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    creditLedgerId = spend.ledgerId;
    // Team pools are suite-wide (keyed by team); stamp which app spent the credit.
    if (creditLedgerId) {
      const { error: tagError } = await service.rpc("tag_team_ledger_app_key", {
        p_ledger_id: creditLedgerId,
        p_app_key: APP_KEY,
      });
      if (tagError) console.warn("tag_team_ledger_app_key failed (migration 2002 not applied?):", tagError.message);
    }

    await service.from("team_videos").update({ status: "processing" }).eq("id", videoId);
    await service
      .from("team_video_batches")
      .update({ status: "processing" })
      .eq("id", batchId);

    // ---- Sign the frames: the buckets are private ----
    const imageUrls = await signAll(service, rawFrames, FRAMES_BUCKET, userId);
    if (imageUrls.length === 0) {
      throw new Error("Could not access the extracted frames for this video");
    }

    // ---- Prompt ----
    const durationMs =
      typeof video_duration_ms === "number" && video_duration_ms > 0
        ? Math.round(video_duration_ms)
        : null;

    const perFrameTimes: number[] =
      frame_times_ms && frame_times_ms.length === rawFrames.length
        ? frame_times_ms
            .slice(0, imageUrls.length)
            .map((t) => (Number.isFinite(t) ? Math.max(0, Math.round(t)) : 0))
        : imageUrls.map((_, i) =>
            durationMs && imageUrls.length > 1
              ? Math.round((i / (imageUrls.length - 1)) * (durationMs - 1))
              : i,
          );

    const timelineLines = imageUrls.map((_, i) => {
      const t = perFrameTimes[i] ?? 0;
      const clock = formatMsAsClock(t);
      if (durationMs) {
        const pct = ((t / durationMs) * 100).toFixed(1);
        return `- Image ${i + 1}: ~${t} ms (${clock}) ≈ ${pct}% through the run`;
      }
      return `- Image ${i + 1}: ~${t} ms (${clock}) — use frame order for sequence`;
    });

    const turnLines =
      Array.isArray(phase_windows_ms) && phase_windows_ms.length > 0
        ? phase_windows_ms
            .map(
              (w, i) =>
                `- Phase ${i + 1}: roughly ${Math.round(w[0])}–${Math.round(w[1])} ms`,
            )
            .join("\n")
        : null;

    const tags = [
      video.horse_name ? `Horse: ${video.horse_name}` : null,
      video.event_type ? `Event: ${video.event_type}` : null,
      video.drill_name ? `Drill: ${video.drill_name}` : null,
    ]
      .filter(Boolean)
      .join(" | ");

    // Coaching rules shared by both engines. `cite` and `timeline` are the
    // only engine-specific words; the frames wording is unchanged.
    const COACHING_RULES_TEAM = `- run_outcome: barrier_broken, catch_result (legal_neck only when the loop goes over the head and holds around the neck), string_release, swings_observed, throw_frame and catch_frame (1-based image numbers or null), estimated_time_seconds (null if you cannot see both the start and the string break).
- This is coaching only. Never present an official time or a legal/illegal ruling as final; arena officials decide.`;
    const coachingRules = (cite: string, timeline: string) => `${DISCIPLINE_CHECK_PROMPT}

The run context tags above come from the coach's upload form and are NOT evidence of the event.
Set is_breakaway_roping true ONLY if discipline_check.event_type is "breakaway_roping". If NOT, set overall_score=0, empty arrays, and say plainly in summary what the video shows instead.

If it IS breakaway roping, assess and describe specifically (${cite}; never write "no issues"):
- run phases: ${PHASES.join(", ")} -- note what the rider did well or poorly in each
- strengths: what the rider did well
- timestamps: notable moments on the ${timeline} (mm:ss form), each marked good or mistake
- overall_score: 0..100
${COACHING_RULES_TEAM}

MISTAKES -- the category MUST be one of these codes exactly. Do not invent a
category; if nothing fits, use "other" and describe it:
${faultTaxonomyPrompt()}

For each mistake set phase to the run phase it belongs to, or null when it applies
to the whole run. Set per-mistake confidence honestly: a fault you are inferring
rather than seeing belongs below 0.5.

Output must match the JSON schema only (no markdown fences).`;

    const prompt = `${ROLE_LINE} analyzing one rider's run for a TEAM review.
${tags ? `Run context: ${tags}\n` : ""}
FRAME TIMELINE (each line corresponds to the next image, in order):
${timelineLines.join("\n")}
${durationMs ? `Total run length ~${durationMs} ms (${formatMsAsClock(durationMs)}).` : "Total run length unknown — infer sequence from frame order."}
${turnLines ? `\nESTIMATED PHASE WINDOWS:\n${turnLines}` : ""}

You are analyzing ${imageUrls.length} still frames from ONE breakaway roping run (start, rate, throw, catch, string break, stop). Frames are NOT video: be evidence-based, and use the confidence fields (0..1) to express uncertainty. It is better to report two faults you can actually see than six you inferred.

${coachingRules('cite 1-based frame numbers for every claim, e.g. "Frames 5-6: ..."', "ms timeline")}`;

    const openaiModel = Deno.env.get("OPENAI_VIDEO_ANALYSIS_MODEL")?.trim() || "gpt-5.4";

    /** Today's engine: still frames -> OpenAI Responses API. Returns raw text. */
    const runFramesEngine = async (): Promise<string> => {
      const inputContent: Array<
        | { type: "input_text"; text: string }
        | { type: "input_image"; image_url: string; detail: "high" | "low" | "auto" }
      > = [{ type: "input_text", text: prompt }];
      for (const url of imageUrls) {
        inputContent.push({ type: "input_image", image_url: url, detail: "auto" });
      }

      const openaiResponse = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiApiKey}`,
        },
        body: JSON.stringify({
          model: openaiModel,
          input: [{ type: "message", role: "user", content: inputContent }],
          max_output_tokens: 8192,
          temperature: 0.3,
          text: {
            format: {
              type: "json_schema",
              name: "team_breakaway_video_analysis",
              strict: true,
              schema: TEAM_VIDEO_ANALYSIS_SCHEMA,
            },
          },
        }),
      });

      if (!openaiResponse.ok) {
        const errorText = await openaiResponse.text();
        console.error("OpenAI API error for team video", videoId, errorText);
        throw new Error(
          `OpenAI API request failed: ${openaiResponse.status}`,
        );
      }

      const openaiData = (await openaiResponse.json()) as Record<string, unknown>;
      return extractAssistantText(openaiData);
    };

    // ---- Engine switch (AI_TEAM_VIDEO_ENGINE, default frames) ----
    const teamEnv = teamEngineConfigFromEnv((k) => Deno.env.get(k));
    const geminiCfg = teamEnv.engine === "frames" ? null : geminiConfigFromEnv((k) => Deno.env.get(k));
    let videoPath: string | null = null;
    if (teamEnv.engine !== "frames" && geminiCfg) {
      // Looked up only when Gemini may run, so the default path reads exactly
      // the same columns as before.
      const { data: pathRow, error: pathError } = await service
        .from("team_videos")
        .select("storage_path, video_url")
        .eq("id", videoId)
        .single();
      if (pathError) console.warn("Team video path lookup failed:", pathError.message);
      videoPath = pathRow ? teamVideoObjectPath(pathRow as { storage_path?: string | null; video_url?: string | null }) : null;
    }
    const plan = planEngineRun(teamEnv.engine, { hasGeminiKey: Boolean(geminiCfg), hasClip: Boolean(videoPath) });
    if (plan.fallbackReason) {
      console.warn(`AI_TEAM_VIDEO_ENGINE=${teamEnv.engine} but ${plan.fallbackReason} - using frames`);
    }

    /** Gemini over the stored team video (up to 120 s). Raw text + timing/usage. */
    const runGeminiEngine = async () => {
      const started = Date.now();
      const { data: signed, error: signError } = await service.storage
        .from(TEAM_VIDEOS_BUCKET)
        .createSignedUrl(videoPath!, 600);
      if (signError || !signed?.signedUrl) {
        throw new Error(`Team video could not be signed: ${signError?.message ?? "no URL"}`);
      }
      const bytes = await fetchVideoBytesCapped(signed.signedUrl);
      const window = teamClipWindow(durationMs);
      const videoPrompt = `${ROLE_LINE} watching ONE video clip of a rider's breakaway run for a TEAM review (up to ${TEAM_MAX_CLIP_MS / 1000} seconds).
${tags ? `Run context: ${tags}\n` : ""}${durationMs ? `Total video length ~${durationMs} ms (${formatMsAsClock(durationMs)}).` : ""}
${turnLines ? `\nESTIMATED PHASE WINDOWS:\n${turnLines}` : ""}

This is real video of ONE breakaway roping run (start, rate, throw, catch, string break, stop). Be evidence-based: never describe something you cannot see, and use the confidence fields (0..1) to express uncertainty. It is better to report two faults you can actually see than six you inferred.

${coachingRules('cite the video time (m:ss) for every claim, e.g. "0:12-0:14: ..."', "video timeline")}`;
      console.log(`Calling Gemini (${geminiCfg!.model}, ${geminiCfg!.fps} fps, ${geminiCfg!.mediaResolution}) for team video:`, videoId);
      const result = await runGeminiVideoAnalysis(
        {
          bytes,
          mimeType: videoMimeFromPath(videoPath!),
          prompt: videoPrompt,
          schema: TEAM_VIDEO_ANALYSIS_SCHEMA,
          startMs: window.startMs,
          endMs: window.endMs,
          maxClipMs: TEAM_MAX_CLIP_MS,
        },
        geminiCfg!,
      );
      return { ...result, ms: Date.now() - started };
    };

    let analysisText: string;
    let engineUsed: "frames" | "gemini" = "frames";
    let engineFallback: string | null = plan.fallbackReason;

    if (plan.primary === "gemini") {
      try {
        const g = await runGeminiEngine();
        parseTeamAnalysisText(g.text, "gemini"); // validate before trusting it
        analysisText = g.text;
        engineUsed = "gemini";
        console.log("Gemini team analysis ok:", videoId, g.model, g.usedFallback ? "(fallback model)" : "", g.transport);
      } catch (geminiError) {
        engineFallback = errorText(geminiError);
        console.error("Gemini failed for team video, falling back to frames:", videoId, engineFallback);
        analysisText = await runFramesEngine();
      }
    } else if (plan.runGemini) {
      // both: run in parallel; the team gets frames, both go to the comparison table.
      const framesStarted = Date.now();
      let framesMs: number | null = null;
      const [framesRes, geminiRes] = await Promise.allSettled([
        runFramesEngine().finally(() => {
          framesMs = Date.now() - framesStarted;
        }),
        runGeminiEngine(),
      ]);
      let geminiResult: Record<string, unknown> | null = null;
      let geminiError: string | null = null;
      if (geminiRes.status === "fulfilled") {
        try {
          geminiResult = finalizeTeamAnalysis(parseTeamAnalysisText(geminiRes.value.text, "gemini")).analysisData;
        } catch (e) {
          geminiError = errorText(e);
        }
      } else {
        geminiError = errorText(geminiRes.reason);
      }
      let framesResult: Record<string, unknown> | null = null;
      let framesError: string | null = null;
      if (framesRes.status === "fulfilled") {
        try {
          framesResult = finalizeTeamAnalysis(parseTeamAnalysisText(framesRes.value, "frames")).analysisData;
        } catch (e) {
          framesError = errorText(e);
        }
      } else {
        framesError = errorText(framesRes.reason);
      }
      try {
        const { error: cmpError } = await service.from("analysis_engine_comparisons").insert(
          buildTeamComparisonRow({
            teamVideoId: videoId,
            userId,
            framesModel: openaiModel,
            geminiModel: geminiRes.status === "fulfilled" ? geminiRes.value.model : geminiCfg!.model,
            framesResult,
            geminiResult,
            framesError,
            geminiError,
            framesMs,
            geminiMs: geminiRes.status === "fulfilled" ? geminiRes.value.ms : null,
            geminiUsage: geminiRes.status === "fulfilled" ? geminiRes.value.usage : null,
            videoPath,
          }) as never, // untyped client (same as the other inserts here)
        );
        // Never blocks the team result (e.g. migration 126 not applied yet).
        if (cmpError) console.warn("Team engine comparison insert failed:", cmpError.message);
      } catch (e) {
        console.warn("Team engine comparison insert threw:", errorText(e));
      }
      if (framesRes.status === "rejected") throw framesRes.reason;
      analysisText = framesRes.value;
    } else {
      analysisText = await runFramesEngine();
    }

    const { analysisData, gate } = finalizeTeamAnalysis(parseTeamAnalysisText(analysisText, engineUsed));
    if (teamEnv.engine !== "frames") {
      analysisData.engine_used = engineUsed;
      if (engineFallback) analysisData.engine_fallback = true;
    }
    if (!gate.accepted) {
      // Not a breakaway run: return the analysis to the team pool.
      await refundCredit(service, creditLedgerId, "gate_rejected");
      creditLedgerId = null;
    }
    const finalMistakes = analysisData.mistakes as unknown[];

    const timestamps = Array.isArray(analysisData.timestamps) ? analysisData.timestamps : [];
    const confidence =
      typeof analysisData.confidence === "number" ? analysisData.confidence : null;

    const { error: upsertError } = await service.from("run_analysis_results").upsert(
      {
        video_id: videoId,
        analysis_data: analysisData,
        mistakes_identified: finalMistakes,
        timestamps,
        confidence_score: confidence,
        taxonomy_version: FAULT_TAXONOMY_VERSION,
        analyzed_at: new Date().toISOString(),
      },
      { onConflict: "video_id" },
    );
    if (upsertError) {
      throw new Error(`Failed to store analysis result: ${upsertError.message}`);
    }

    await service.from("team_videos").update({ status: "completed" }).eq("id", videoId);
    await refreshBatchProgress(service, batchId);

    return new Response(
      JSON.stringify({ success: true, video_id: videoId, analysis: analysisData }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("analyze-team-video error:", error);

    // A failed analysis never costs the team pool.
    if (serviceRef) await refundCredit(serviceRef, creditLedgerId, "analysis_failed");

    if (serviceRef && videoId) {
      try {
        await serviceRef.from("team_videos").update({ status: "failed" }).eq("id", videoId);
        if (batchId) await refreshBatchProgress(serviceRef, batchId);
      } catch (markFailure) {
        console.error("Failed to mark team video failed:", markFailure);
      }
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: publicErrorMessage(error),
      }),
      {
        status: error instanceof CreditCheckUnavailableError ? 503 : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
