/**
 * Analyze-video Edge Function
 *
 * IMPORTANT: OpenAI's Vision API (image_url) only accepts IMAGES (JPEG, PNG, etc.),
 * NOT video files (MP4, MOV). The app must extract keyframes and pass them as
 * frame_urls for video analysis to work.
 *
 * Engine switch (AI_VIDEO_ENGINE): `frames` (default, the path above), `gemini`
 * (the uploaded clip goes to Gemini as video, frames are the fallback) or
 * `both` (A/B: both run, results stored in analysis_engine_comparisons, rider
 * sees frames). Credits (migration 123) are spent before the AI call and
 * refunded on gate rejection or failure.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildRestingAsymmetryPrompt,
  buildScalePrompt,
  CALIBRATED_MEASUREMENTS_SCHEMA,
  extractCalibratedMeasurements,
} from "../_shared/baselineScaling.ts";
import {
  CreditCheckUnavailableError,
  isMissingObjectError,
  noCreditsBody,
  commitCredit,
  decideOutputScope,
  refundCredit,
  reserveCredit,
} from "../_shared/entitlement.ts";
import { clipRequired, engineConfigFromEnv, planEngineRun } from "../_shared/engine.ts";
import {
  geminiConfigFromEnv,
  MAX_CLIP_MS,
  runGeminiVideoAnalysis,
  videoMimeFromPath,
} from "../_shared/gemini.ts";
import { isOwnedStorageRef } from "../_shared/storageScope.ts";
import { signAll } from "../_shared/analysisAuth.ts";
import {
  DISCIPLINE_CHECK_PROMPT,
  DISCIPLINE_CHECK_SCHEMA,
  evaluateDisciplineCheckFor,
  NO_VISIBLE_FAULT_NOTE,
} from "../_shared/disciplineGate.ts";
import { publicErrorMessage } from "../_shared/publicError.ts";
import {
  APP_KEY,
  COACHING_RULES,
  DISCIPLINE_KEY,
  evaluateBreakawayEvidence,
  FAULT_CODES,
  FAULT_TAXONOMY_VERSION,
  faultTaxonomyPrompt,
  isHighDetailFrame,
  normalizeFaultCode,
  PHASES,
  rejectionMessage,
  ROLE_LINE,
  RUN_OUTCOME_SCHEMA,
} from "../_shared/discipline/breakaway.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface AnalyzeVideoRequest {
  video_url: string;
  frame_urls?: string[];
  /** Millisecond offset in source video for each frame_url (same length when provided). */
  frame_times_ms?: number[];
  /** Total video duration in milliseconds (optional, improves timeline context). */
  video_duration_ms?: number | null;
  run_id?: string;
  video_id?: string;
  /** "config": return the engine settings only (no AI call, no credit). */
  action?: "config";
  /** Horse in this run: picks that horse's walk-around baseline (migration 125). */
  horse_id?: string | null;
  /** Object path in the private run-clips bucket ({uid}/...), sent only when clip_required. */
  clip_path?: string | null;
  clip_start_ms?: number | null;
  clip_end_ms?: number | null;
}

/** Private bucket for short run clips used by the Gemini engine (migration 124). */
const CLIP_BUCKET = "run-clips";

const VIDEO_ANALYSIS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  // discipline_check is FIRST on purpose: the model writes down what it sees
  // (calf? rope? second roper? rider leaving the horse?) before it scores anything.
  required: [
    "discipline_check",
    "is_breakaway_roping",
    "confidence",
    "overall_score",
    "summary",
    "run_outcome",
    "phase_assessments",
    "strengths",
    "improvements",
    "faults",
    "key_moments",
    "limitations",
  ],
  properties: {
    discipline_check: DISCIPLINE_CHECK_SCHEMA,
    is_breakaway_roping: { type: "boolean" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    overall_score: { type: "number" },
    summary: { type: "string" },
    run_outcome: RUN_OUTCOME_SCHEMA,
    // One entry per run phase, each tied to the frames it is based on.
    phase_assessments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["phase", "rating", "observation", "frames"],
        properties: {
          phase: { type: "string", enum: [...PHASES] },
          rating: { type: "string", enum: ["good", "needs_work", "major_issue", "not_visible"] },
          observation: { type: "string" },
          frames: { type: "array", items: { type: "integer" } },
        },
      },
    },
    strengths: { type: "array", items: { type: "string" } },
    improvements: { type: "array", items: { type: "string" } },
    // Coded faults. `improvements` stays free text for the existing UI; this
    // list is what a rider's season trend and the team prevalence roll up on,
    // and both only work if everyone names the same fault the same way.
    faults: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "description", "severity", "phase", "confidence"],
        properties: {
          category: { type: "string", enum: FAULT_CODES },
          description: { type: "string" },
          severity: { type: "string", enum: ["low", "medium", "high"] },
          phase: { anyOf: [{ type: "string", enum: [...PHASES] }, { type: "null" }] },
          confidence: { type: "number" },
        },
      },
    },
    key_moments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["timestamp", "description", "type"],
        properties: {
          timestamp: { type: "string" },
          description: { type: "string" },
          type: { type: "string", enum: ["good", "improvement"] },
        },
      },
    },
    limitations: { type: "string" },
  },
};

/**
 * The structured-output schema for one analysis. When a baseline supplies a
 * real horse height we extend the strict schema with a required
 * `calibrated_measurements` object so the model must return real inches/feet
 * alongside the qualitative analysis. Without a baseline the schema is
 * unchanged and the run stays proportional only.
 */
function buildAnalysisSchema(includeCalibration: boolean): Record<string, unknown> {
  if (!includeCalibration) return VIDEO_ANALYSIS_JSON_SCHEMA;

  const base = VIDEO_ANALYSIS_JSON_SCHEMA;
  const baseProps = base.properties as Record<string, unknown>;
  const baseRequired = base.required as string[];
  return {
    ...base,
    required: [...baseRequired, "calibrated_measurements"],
    properties: {
      ...baseProps,
      calibrated_measurements: CALIBRATED_MEASUREMENTS_SCHEMA,
    },
  };
}

type ResponsesOutputBlock = { type?: string; text?: string };
type ResponsesOutputItem = {
  type?: string;
  role?: string;
  content?: ResponsesOutputBlock[];
};

/** Aggregate assistant `output_text` from a Responses API JSON body (raw fetch, no SDK). */
function extractAssistantText(data: Record<string, unknown>): string {
  const topError = data.error as { message?: string } | undefined;
  if (topError && typeof topError.message === "string") {
    throw new Error(`OpenAI response error: ${topError.message}`);
  }

  const status = data.status;
  const incomplete = data.incomplete_details as { reason?: string } | undefined;

  if (status === "failed") {
    throw new Error("OpenAI response status failed");
  }
  if (status !== "completed") {
    const reason = incomplete?.reason ? ` reason=${incomplete.reason}` : "";
    throw new Error(`OpenAI response not completed (status=${String(status)}${reason})`);
  }

  const output = data.output as ResponsesOutputItem[] | undefined;
  if (!Array.isArray(output)) {
    throw new Error("OpenAI response missing output array");
  }

  const parts: string[] = [];
  for (const item of output) {
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    if (item.role != null && item.role !== "assistant") continue;
    for (const block of item.content) {
      if (block.type === "output_text" && typeof block.text === "string") {
        parts.push(block.text);
      }
      if ("refusal" in block) {
        const r = (block as { refusal?: string }).refusal;
        if (typeof r === "string" && r.length > 0) {
          throw new Error(`OpenAI content refusal: ${r.slice(0, 300)}`);
        }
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
    if (c === "\"" && !escape) {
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

function formatMsAsClock(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function normalizeFrameTimes(
  frameCount: number,
  frameTimesMs: number[] | undefined,
  videoDurationMs: number | null,
): number[] {
  const out: number[] = [];
  if (frameTimesMs && frameTimesMs.length === frameCount) {
    return frameTimesMs.map((t) => (Number.isFinite(t) ? Math.max(0, Math.round(t)) : 0));
  }
  if (videoDurationMs && videoDurationMs > 0 && frameCount > 0) {
    for (let i = 0; i < frameCount; i++) {
      const f = frameCount === 1 ? 0.5 : i / (frameCount - 1);
      out.push(Math.round(f * (videoDurationMs - 1)));
    }
    return out;
  }
  for (let i = 0; i < frameCount; i++) {
    out.push(i);
  }
  return out;
}

/** Parse the model's JSON text (whole body, or the first balanced object). */
function parseAnalysisText(text: string, label: string): Record<string, unknown> {
  const trimmed = text.trim();
  let jsonStr: string | null = null;
  try {
    JSON.parse(trimmed);
    jsonStr = trimmed;
  } catch {
    jsonStr = extractJsonObject(trimmed);
  }
  if (!jsonStr) {
    console.error(`No JSON found in ${label} response:`, text.substring(0, 500));
    throw new Error(`Failed to parse AI analysis (${label}): no JSON object`);
  }
  let data: unknown;
  try {
    data = JSON.parse(jsonStr);
  } catch (e) {
    throw new Error(`Failed to parse AI analysis (${label}): ${e instanceof Error ? e.message : "invalid JSON"}`);
  }
  if (!data || typeof data !== "object" || !("overall_score" in data) || !("summary" in data)) {
    throw new Error("AI analysis response was incomplete or invalid.");
  }
  return data as Record<string, unknown>;
}

/**
 * Same post-processing for every engine: coded faults normalized to the
 * 20-fault taxonomy, then the discipline gate. Mutates and returns `analysisData`.
 */
function finalizeAnalysis(analysisData: Record<string, unknown>, analysisId: string | undefined) {
  // Normalize the coded faults even though the schema constrains them: one
  // stray value would fragment this rider's season trend.
  const codedFaults = (Array.isArray(analysisData.faults) ? analysisData.faults : []).map(
    (f) => {
      const row = (f ?? {}) as Record<string, unknown>;
      return { ...row, category: normalizeFaultCode(row.category) };
    },
  );
  analysisData.faults = codedFaults;
  analysisData.taxonomy_version = FAULT_TAXONOMY_VERSION;

  // Discipline gate: fixed rules on the model's own evidence. A steer, a
  // second roper or a rider leaving the horse means it is not breakaway, no
  // matter what label the model picked.
  const gate = evaluateDisciplineCheckFor(analysisData.discipline_check, evaluateBreakawayEvidence, rejectionMessage);
  analysisData.analysis_version = "v2-discipline-gate";
  analysisData.discipline = DISCIPLINE_KEY;
  analysisData.detected_event = gate.detected_event;
  analysisData.rejected = !gate.accepted;
  analysisData.gate_reasons = gate.reasons;
  if (!gate.accepted) {
    console.log("Discipline gate rejected analysis", analysisId, gate.verdict, gate.detected_event);
    Object.assign(analysisData, {
      is_breakaway_roping: false,
      overall_score: 0,
      summary: gate.message,
      run_outcome: null,
      phase_assessments: [],
      strengths: [],
      improvements: [gate.message],
      faults: [],
      key_moments: [],
    });
  } else {
    analysisData.is_breakaway_roping = true;
    const improvements = Array.isArray(analysisData.improvements) ? analysisData.improvements : [];
    if (improvements.length === 0 && codedFaults.length === 0) {
      analysisData.improvements = [NO_VISIBLE_FAULT_NOTE];
      analysisData.confidence = "low";
    }
  }
  return { analysisData, gate };
}

const QUICK_CHECK_ADDON = `

QUICK CHECK MODE (free monthly check): keep it short. Still fill every schema field, but list only the 1-2 most important improvements, record only those faults, give one drill to fix the top one inside improvements, and keep each phase observation to one sentence.`;

const VIDEO_MODE_NOTE = `

VIDEO MODE: you are watching the real clip, not still frames, so use the motion between moments (the start, rate, swing, delivery, catch and string break). Wherever these instructions say "frame" or "image number", use the whole second of the clip instead (frames: [7, 8] means 0:07-0:08), and cite mm:ss timestamps in strengths and improvements (e.g. "0:07-0:08: ...").`;

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };
const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: corsHeaders,
    });
  }

  let analysisId: string | undefined;
  let creditLedgerId: string | null = null;

  try {
    console.log("Analyze-video request received");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const openaiApiKey = Deno.env.get("OPENAI_API_KEY");

    if (!openaiApiKey) {
      throw new Error("OPENAI_API_KEY environment variable is not set");
    }
    // Optional secret: OPENAI_VIDEO_ANALYSIS_MODEL (defaults to gpt-5.4). Set in Supabase Dashboard → Edge Functions → Secrets.

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new Error("Missing authorization header");
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: userError } = await supabase.auth.getUser(token);

    if (userError || !user) {
      throw new Error("Unauthorized");
    }

    const body: AnalyzeVideoRequest = await req.json();
    const engineEnv = engineConfigFromEnv((k) => Deno.env.get(k));

    // The app asks first whether it should upload the clip (only when an
    // engine that watches video is switched on). No AI call, no credit spent.
    if (body.action === "config") {
      return new Response(
        JSON.stringify({
          success: true,
          engine: engineEnv.engine,
          clip_required: clipRequired(engineEnv.engine, engineEnv.hasGeminiKey),
          clip_bucket: CLIP_BUCKET,
          max_clip_ms: MAX_CLIP_MS,
        }),
        { headers: jsonHeaders },
      );
    }

    const { video_url, frame_urls, frame_times_ms, video_duration_ms, run_id, video_id } = body;
    const horseId = isUuid(body.horse_id) ? body.horse_id : null;
    console.log("Analyze-video payload identifiers:", {
      video_id: video_id ?? null,
      run_id: run_id ?? null,
      horse_id: horseId,
      has_video_url: Boolean(video_url),
      has_clip: Boolean(body.clip_path),
      frame_count: frame_urls?.length ?? 0,
      has_frame_times: Boolean(frame_times_ms?.length),
      video_duration_ms: video_duration_ms ?? null,
    });

    if (!video_url && (!frame_urls || frame_urls.length === 0)) {
      throw new Error("Either video_url or frame_urls (array of image URLs) is required");
    }

    const rawFrameUrls = frame_urls && frame_urls.length > 0
      ? frame_urls
      : null;

    // The video-frames bucket is private as of migration 098, so the public
    // URLs the client builds no longer resolve. Sign them for OpenAI.
    const imageUrls = rawFrameUrls
      ? await signAll(supabase, rawFrameUrls, "video-frames", 900, user.id)
      : null;

    if (!imageUrls || imageUrls.length === 0) {
      console.error("Missing/empty frame_urls for analyze-video request", {
        video_id,
        run_id,
        has_video_url: Boolean(video_url),
      });
      throw new Error(
        "No video frames were available for analysis. Please try selecting the video again and re-running analysis.",
      );
    }

    analysisId = video_id;

    if (!analysisId) {
      const { data: newAnalysis, error: insertError } = await supabase
        .from("video_analyses")
        .insert({
          user_id: user.id,
          run_id: run_id || null,
          video_url: video_url || imageUrls[0],
          analysis_status: "processing",
        })
        .select()
        .single();

      if (insertError || !newAnalysis) {
        console.error("Insert error:", insertError);
        throw new Error(`Failed to create video analysis record: ${insertError?.message || "Unknown error"}`);
      }

      analysisId = newAnalysis.id;
      console.log("Analyze-video created analysis row:", analysisId);
    } else {
      const { data: existing, error: fetchError } = await supabase
        .from("video_analyses")
        .select("id, user_id")
        .eq("id", analysisId)
        .single();

      if (fetchError || !existing) {
        throw new Error("Video analysis record not found");
      }
      if (existing.user_id !== user.id) {
        throw new Error("Unauthorized to update this video analysis");
      }

      await supabase
        .from("video_analyses")
        .update({ analysis_status: "processing" })
        .eq("id", analysisId)
        .eq("user_id", user.id);
      console.log("Analyze-video set processing for analysis:", analysisId);
    }

    // ------------------------------------------------------------------
    // Credits (migration 123): spend BEFORE any AI call, refund if the run is
    // rejected by the discipline gate or fails. Nothing is blocked while
    // analysis_credit_settings.enforcement_enabled is false (the default).
    // ------------------------------------------------------------------
    const spend = await reserveCredit(supabase, {
      userId: user.id,
      appKey: APP_KEY,
      analysisRef: analysisId ?? null,
    });
    if (!spend.allowed) {
      console.log("Analyze-video blocked: no credits", { user: user.id, analysis: analysisId });
      await supabase
        .from("video_analyses")
        .update({ analysis_status: "failed", processed_at: new Date().toISOString() })
        .eq("id", analysisId)
        .eq("user_id", user.id);
      analysisId = undefined; // already marked; nothing for the catch block to do
      return new Response(JSON.stringify(noCreditsBody(spend)), { status: 402, headers: jsonHeaders });
    }
    creditLedgerId = spend.ledgerId;
    const quickMode = spend.mode === "quick";
    // Scaling and resting asymmetry are premium-only, decided here on the server.
    const scope = decideOutputScope(spend.tier ?? "none", spend.mode, spend.enforced);

    // ------------------------------------------------------------------
    // Run-scaling link: if the user has an active walk-around baseline with a
    // confirmed horse height, we can turn this run's pixels into real inches.
    // With a horse_id the baseline must be for that horse (migration 125).
    // Lookup is best-effort — any failure falls back to proportional analysis.
    // ------------------------------------------------------------------
    let scaleBaselineId: string | null = null;
    let scalePromptAddon = "";
    let calibrationRequested = false;
    if (scope.scaling) try {
      let baselineRes = horseId
        ? await supabase.rpc("get_active_baseline_for_horse", { p_user_id: user.id, p_horse_id: horseId })
        : await supabase.rpc("get_active_baseline", { p_user_id: user.id });
      if (horseId && baselineRes.error && isMissingObjectError(baselineRes.error)) {
        console.warn("get_active_baseline_for_horse missing (migration 125 not applied) - using get_active_baseline");
        baselineRes = await supabase.rpc("get_active_baseline", { p_user_id: user.id });
      }
      const { data: baselineRows, error: baselineError } = baselineRes;
      if (baselineError) {
        console.warn("Baseline lookup failed, continuing without scale:", baselineError.message);
      } else {
        const baseline = Array.isArray(baselineRows) ? baselineRows[0] : baselineRows;
        const scaleInches = baseline?.scale_reference_inches != null
          ? Number(baseline.scale_reference_inches)
          : NaN;
        const baselineMeasurements = (baseline?.measurements ?? null) as Record<string, unknown> | null;
        if (baseline?.id && Number.isFinite(scaleInches) && scaleInches > 0) {
          scaleBaselineId = baseline.id as string;
          scalePromptAddon = buildScalePrompt({
            scale_reference_inches: scaleInches,
            measurements: baselineMeasurements,
          });
          calibrationRequested = true;
          console.log(
            `Active baseline ${scaleBaselineId} found (height ${scaleInches} in) — scaling this run.`,
          );
        } else if (baseline?.id) {
          // Baseline exists but has no confirmed height: record which one, but
          // do not ask for inches — the analysis stays proportional.
          scaleBaselineId = baseline.id as string;
          console.log(
            `Active baseline ${scaleBaselineId} found but no scale height — proportional analysis only.`,
          );
        } else {
          console.log("No active baseline for user — proportional analysis only.");
        }
        // The pair's normal at-rest tilt, so it is not flagged as a fault every run.
        if (baseline?.id) scalePromptAddon += buildRestingAsymmetryPrompt(baselineMeasurements);
      }
    } catch (baselineLookupError) {
      console.warn(
        "Baseline lookup threw, continuing without scale:",
        baselineLookupError instanceof Error ? baselineLookupError.message : baselineLookupError,
      );
    }

    let videoDurationMsForPrompt: number | null =
      typeof video_duration_ms === "number" &&
        Number.isFinite(video_duration_ms) &&
        video_duration_ms > 0
        ? Math.round(video_duration_ms)
        : null;

    if (videoDurationMsForPrompt == null && analysisId) {
      const { data: durRow } = await supabase
        .from("video_analyses")
        .select("video_duration_seconds")
        .eq("id", analysisId)
        .single();
      const s = durRow?.video_duration_seconds != null
        ? Number(durRow.video_duration_seconds)
        : NaN;
      if (Number.isFinite(s) && s > 0) {
        videoDurationMsForPrompt = Math.round(s * 1000);
      }
    }

    const perFrameTimes = normalizeFrameTimes(
      imageUrls.length,
      frame_times_ms,
      videoDurationMsForPrompt,
    );

    const timelineLines = imageUrls.map((_, i) => {
      const t = perFrameTimes[i] ?? 0;
      const clock = formatMsAsClock(t);
      if (videoDurationMsForPrompt && videoDurationMsForPrompt > 0) {
        const pct = ((t / videoDurationMsForPrompt) * 100).toFixed(1);
        return `- Image ${i + 1} (user message order): ~${t} ms (${clock}) ≈ ${pct}% through the clip`;
      }
      return `- Image ${i + 1}: ~${t} ms (${clock}) — use frame order for sequence`;
    });

    const timelineBlock = [
      "FRAME TIMELINE (each line matches the next image in the user message, in order):",
      ...timelineLines,
      videoDurationMsForPrompt
        ? `Total clip length (approximate): ${videoDurationMsForPrompt} ms (${formatMsAsClock(videoDurationMsForPrompt)}).`
        : "Total clip length: unknown — infer sequence only from frame order.",
    ].join("\n");

    // Shared coaching instructions (both engines use the same rules, schema and taxonomy).
    const coachingBody = `${DISCIPLINE_CHECK_PROMPT}

Set is_breakaway_roping to true ONLY if discipline_check.event_type is "breakaway_roping".

STEP 2 — IF IT IS NOT BREAKAWAY ROPING (or unclear): overall_score 0, run_outcome with catch_result "not_visible", string_release "not_visible" and nulls, phase_assessments, strengths, improvements, faults and key_moments empty, and summary says plainly what the video shows instead.

STEP 3 — IF IT IS BREAKAWAY ROPING, coach it:
- phase_assessments: one entry for EACH phase (${PHASES.join(", ")}). rating is "good", "needs_work", "major_issue", or "not_visible" when no frame shows that phase. observation must say what you see (horse standing in the box, start against the barrier, rate and position on the calf, swing and delivery, catch, string break, the horse's stop, rider balance) and cite frames.
${COACHING_RULES}
- strengths and improvements: specific and actionable, each citing its frames, e.g. "Frames 5-6: you threw from too far back; ride one more stride to the calf's hip before delivering." Most important first. Do NOT write "no issues".
- overall_score: honest 0-100. Do not default to high scores when evidence is thin; lower the confidence instead.
- key_moments: timestamps in mm:ss aligned with the frame timeline.
- limitations: one or two sentences on what these frames could not show (camera angle, distance, the catch hidden, blur).${scalePromptAddon}

FAULTS: in addition to the free-text "improvements" list, record each problem
you can actually see in "faults", using one of these codes exactly. Never invent a code;
if nothing fits, use "other" and say what it is in the description:
${faultTaxonomyPrompt()}

Set phase to the run phase the fault belongs to, or null. Set per-fault confidence honestly:
anything you are inferring rather than seeing belongs below 0.5. Two faults you can defend
beat six you guessed.${quickMode ? QUICK_CHECK_ADDON : ""}

Output must match the JSON schema only (no markdown fences).`;

    const prompt = `${ROLE_LINE} reviewing ${imageUrls.length} still frames taken from ONE video. ${timelineBlock}

Frames are NOT video: a breakaway run lasts only a few seconds, so missed instants can hide the catch or the string break. Be evidence-based. Never describe something you cannot see in a specific frame.

${coachingBody}`;

    const analysisSchema = buildAnalysisSchema(calibrationRequested);

    /** Today's engine: still frames -> OpenAI Responses API. Returns raw text. */
    const runFramesEngine = async (): Promise<string> => {
      const inputContent: Array<
        | { type: "input_text"; text: string }
        | { type: "input_image"; image_url: string; detail: "high" | "low" | "auto" }
      > = [{ type: "input_text", text: prompt }];

      let highDetailCount = 0;
      let lowDetailCount = 0;
      let autoDetailCount = 0;

      for (let i = 0; i < imageUrls.length; i++) {
        const t = perFrameTimes[i] ?? 0;
        let detail: "high" | "low" | "auto" = "low";
        if (quickMode) {
          detail = "low"; // Quick Check: cheapest pass
        } else if (videoDurationMsForPrompt && videoDurationMsForPrompt >= 2000) {
          detail = isHighDetailFrame(t, videoDurationMsForPrompt) ? "high" : "low";
        } else {
          detail = "auto";
        }
        if (detail === "high") highDetailCount++;
        else if (detail === "low") lowDetailCount++;
        else autoDetailCount++;

        inputContent.push({
          type: "input_image",
          image_url: imageUrls[i],
          detail,
        });
      }

      const openaiModel = Deno.env.get("OPENAI_VIDEO_ANALYSIS_MODEL")?.trim() || "gpt-5.4";

      console.log(
        `Sending ${imageUrls.length} frames (${highDetailCount} high, ${lowDetailCount} low, ${autoDetailCount} auto detail) model=${openaiModel}${quickMode ? " quick" : ""}`,
      );
      console.log("Calling OpenAI Responses API for analysis:", analysisId);

      const openaiResponse = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${openaiApiKey}`,
        },
        body: JSON.stringify({
          model: openaiModel,
          input: [
            {
              type: "message",
              role: "user",
              content: inputContent,
            },
          ],
          max_output_tokens: 8192,
          temperature: 0.3,
          text: {
            format: {
              type: "json_schema",
              name: "breakaway_roping_video_analysis",
              strict: true,
              schema: analysisSchema,
            },
          },
        }),
      });

      if (!openaiResponse.ok) {
        const errorText = await openaiResponse.text();
        console.error("OpenAI API error for analysis", analysisId, errorText);
        throw new Error(`OpenAI API request failed: ${openaiResponse.status}`);
      }

      const openaiData = await openaiResponse.json() as Record<string, unknown>;
      const text = extractAssistantText(openaiData);
      if (!text) {
        throw new Error("No analysis returned from OpenAI");
      }
      return text;
    };

    // ------------------------------------------------------------------
    // Engine switch (AI_VIDEO_ENGINE, default frames). See _shared/engine.ts.
    // ------------------------------------------------------------------
    const geminiCfg = geminiConfigFromEnv((k) => Deno.env.get(k));
    const clipPath = typeof body.clip_path === "string" && body.clip_path.trim() ? body.clip_path.trim() : null;
    const clipOwned = clipPath ? isOwnedStorageRef({ bucket: CLIP_BUCKET, path: clipPath }, CLIP_BUCKET, user.id) : false;
    if (clipPath && !clipOwned) console.warn("Ignoring clip_path outside the caller's folder");
    const plan = planEngineRun(engineEnv.engine, { hasGeminiKey: Boolean(geminiCfg), hasClip: clipOwned });
    if (plan.fallbackReason) {
      console.warn(`AI_VIDEO_ENGINE=${engineEnv.engine} but ${plan.fallbackReason} - using frames`);
    }

    /** Gemini over the real clip. Returns raw text plus timing/usage. */
    const runGeminiEngine = async () => {
      const started = Date.now();
      const { data: blob, error: dlError } = await supabase.storage.from(CLIP_BUCKET).download(clipPath!);
      if (dlError || !blob) throw new Error(`Gemini clip download failed: ${dlError?.message ?? "no data"}`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const cfg = quickMode
        ? { ...geminiCfg!, fps: 1, mediaResolution: "MEDIA_RESOLUTION_LOW" as const }
        : geminiCfg!;
      const videoPrompt = `${ROLE_LINE} watching ONE video clip of a breakaway run (up to ${MAX_CLIP_MS / 1000} seconds).${VIDEO_MODE_NOTE}

Be evidence-based. Never describe something you cannot see in the clip.

${coachingBody}`;
      console.log(`Calling Gemini (${cfg.model}, ${cfg.fps} fps, ${cfg.mediaResolution}) for analysis:`, analysisId);
      const result = await runGeminiVideoAnalysis(
        {
          bytes,
          mimeType: videoMimeFromPath(clipPath!),
          prompt: videoPrompt,
          schema: analysisSchema,
          startMs: typeof body.clip_start_ms === "number" ? body.clip_start_ms : 0,
          endMs: typeof body.clip_end_ms === "number" ? body.clip_end_ms : null,
        },
        cfg,
      );
      return { ...result, ms: Date.now() - started };
    };

    let analysisText: string;
    let engineUsed: "frames" | "gemini" = "frames";
    let engineFallback: string | null = plan.fallbackReason;

    if (plan.primary === "gemini") {
      try {
        const g = await runGeminiEngine();
        parseAnalysisText(g.text, "gemini"); // validate before trusting it
        analysisText = g.text;
        engineUsed = "gemini";
        console.log("Gemini analysis ok:", analysisId, g.model, g.usedFallback ? "(fallback model)" : "", g.transport, JSON.stringify(g.usage ?? {}));
      } catch (geminiError) {
        engineFallback = geminiError instanceof Error ? geminiError.message : String(geminiError);
        console.error("Gemini failed, falling back to frames:", analysisId, engineFallback);
        analysisText = await runFramesEngine();
      }
    } else if (plan.runGemini) {
      // both: run in parallel; the rider sees frames, both go to the comparison table.
      const framesStarted = Date.now();
      const [framesRes, geminiRes] = await Promise.allSettled([runFramesEngine(), runGeminiEngine()]);
      const framesMs = Date.now() - framesStarted;
      let geminiResult: Record<string, unknown> | null = null;
      let geminiError: string | null = null;
      if (geminiRes.status === "fulfilled") {
        try {
          geminiResult = finalizeAnalysis(parseAnalysisText(geminiRes.value.text, "gemini"), analysisId).analysisData;
        } catch (e) {
          geminiError = e instanceof Error ? e.message : String(e);
        }
      } else {
        geminiError = geminiRes.reason instanceof Error ? geminiRes.reason.message : String(geminiRes.reason);
      }
      let framesResult: Record<string, unknown> | null = null;
      let framesError: string | null = null;
      if (framesRes.status === "fulfilled") {
        try {
          framesResult = finalizeAnalysis(parseAnalysisText(framesRes.value, "frames"), analysisId).analysisData;
        } catch (e) {
          framesError = e instanceof Error ? e.message : String(e);
        }
      } else {
        framesError = framesRes.reason instanceof Error ? framesRes.reason.message : String(framesRes.reason);
      }
      try {
        const { error: cmpError } = await supabase.from("analysis_engine_comparisons").insert({
          video_analysis_id: analysisId,
          user_id: user.id,
          primary_engine: "frames",
          frames_model: Deno.env.get("OPENAI_VIDEO_ANALYSIS_MODEL")?.trim() || "gpt-5.4",
          // The model that actually answered (fallback model if the main one was busy).
          gemini_model: geminiRes.status === "fulfilled" ? geminiRes.value.model : geminiCfg!.model,
          frames_result: framesResult,
          gemini_result: geminiResult,
          frames_error: framesError,
          gemini_error: geminiError,
          frames_ms: framesMs,
          gemini_ms: geminiRes.status === "fulfilled" ? geminiRes.value.ms : null,
          gemini_usage: geminiRes.status === "fulfilled" ? geminiRes.value.usage : null,
          clip_storage_path: clipPath,
        });
        if (cmpError) console.warn("Engine comparison insert failed:", cmpError.message);
      } catch (e) {
        console.warn("Engine comparison insert threw:", e instanceof Error ? e.message : e);
      }
      if (framesRes.status === "rejected") throw framesRes.reason;
      analysisText = framesRes.value;
    } else {
      analysisText = await runFramesEngine();
    }

    const parsed = parseAnalysisText(analysisText, engineUsed);
    console.log("Parsed analysis data:", JSON.stringify(parsed).substring(0, 200));
    console.log(`${engineUsed} analysis parsed successfully for analysis:`, analysisId);

    // Pull the calibrated (real-inch) block back out of the response. Only
    // meaningful when we asked for it (a baseline with a real height existed);
    // null otherwise, which leaves the run proportional.
    let calibratedMeasurements: Record<string, unknown> | null = null;
    if (calibrationRequested) {
      calibratedMeasurements = extractCalibratedMeasurements(analysisText);
      if (calibratedMeasurements) {
        console.log(
          "Calibrated measurements extracted for analysis",
          analysisId,
          JSON.stringify(calibratedMeasurements).substring(0, 200),
        );
      } else {
        console.warn(
          "Calibration was requested but no calibrated block could be parsed for analysis",
          analysisId,
        );
      }
    }

    const { analysisData, gate } = finalizeAnalysis(parsed, analysisId);
    analysisData.engine_used = engineUsed;
    analysisData.analysis_mode = quickMode ? "quick" : "full";
    if (engineFallback && engineEnv.engine !== "frames") analysisData.engine_fallback = true;
    if (!gate.accepted) {
      calibratedMeasurements = null;
      // Not a breakaway run: give the credit back.
      await refundCredit(supabase, creditLedgerId, "gate_rejected");
      creditLedgerId = null;
    }
    const finalFaults = analysisData.faults as Array<{ category?: string }>;

    const outcome = (analysisData.run_outcome ?? null) as Record<string, unknown> | null;

    const { error: updateError } = await supabase
      .from("video_analyses")
      .update({
        analysis_status: "completed",
        ai_insights: analysisData,
        performance_metrics: {
          overall_score: (analysisData.overall_score as number) || 0,
          discipline: DISCIPLINE_KEY,
          barrier_broken: outcome?.barrier_broken ?? null,
          catch_result: outcome?.catch_result ?? null,
          string_release: outcome?.string_release ?? null,
          fault_codes: finalFaults.map((f) => f.category),
          taxonomy_version: FAULT_TAXONOMY_VERSION,
        },
        key_moments: (analysisData.key_moments as unknown[]) || [],
        discipline: DISCIPLINE_KEY,
        baseline_id: scaleBaselineId,
        calibrated_measurements: calibratedMeasurements,
        processed_at: new Date().toISOString(),
      })
      .eq("id", analysisId)
      .eq("user_id", user.id);

    if (updateError) {
      console.error("Update error:", updateError);
      throw new Error(`Failed to update video analysis: ${updateError.message}`);
    }
    console.log("Analyze-video completed and updated DB for analysis:", analysisId);
    // Saved: the reserved credit is now used (a rejected run was already refunded).
    await commitCredit(supabase, creditLedgerId);

    return new Response(
      JSON.stringify({
        success: true,
        analysis_id: analysisId,
        analysis: analysisData,
        baseline_id: scaleBaselineId,
        calibrated_measurements: calibratedMeasurements,
        engine: engineUsed,
        analysis_mode: quickMode ? "quick" : "full",
      }),
      {
        headers: jsonHeaders,
      },
    );
  } catch (error) {
    console.error("Video analysis error:", error);

    if (analysisId || creditLedgerId) {
      try {
        const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const supabase = createClient(supabaseUrl, supabaseServiceKey);

        // A failed analysis never costs the rider a credit.
        await refundCredit(supabase, creditLedgerId, "analysis_failed");

        if (analysisId) {
          await supabase
            .from("video_analyses")
            .update({
              analysis_status: "failed",
              processed_at: new Date().toISOString(),
            })
            .eq("id", analysisId);
        }
      } catch (updateFailure) {
        console.error("Failed to mark analysis as failed:", updateFailure);
      }
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: publicErrorMessage(error),
      }),
      {
        status: error instanceof CreditCheckUnavailableError ? 503 : 500,
        headers: jsonHeaders,
      },
    );
  }
});
