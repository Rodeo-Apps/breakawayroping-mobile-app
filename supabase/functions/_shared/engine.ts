/**
 * AI video engine switch.
 *
 *   AI_VIDEO_ENGINE=frames  (default) today's path: still frames -> OpenAI.
 *   AI_VIDEO_ENGINE=gemini  the clip goes to Gemini as real video; any Gemini
 *                           problem falls back to the frames path.
 *   AI_VIDEO_ENGINE=both    run both, store both in analysis_engine_comparisons,
 *                           and show the rider the frames result (A/B testing).
 *
 * Unknown or empty values mean `frames`, so a typo can never change behavior.
 */

export type VideoEngine = "frames" | "gemini" | "both";

export function selectEngine(value: string | null | undefined): VideoEngine {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "gemini" || v === "both" ? v : "frames";
}

export type EnginePlan = {
  /** Engine whose result the rider sees. */
  primary: "frames" | "gemini";
  runFrames: boolean;
  runGemini: boolean;
  /** Set when Gemini was requested but cannot run (logged, frames used). */
  fallbackReason: string | null;
};

export function planEngineRun(
  engine: VideoEngine,
  opts: { hasGeminiKey: boolean; hasClip: boolean },
): EnginePlan {
  if (engine === "frames") {
    return { primary: "frames", runFrames: true, runGemini: false, fallbackReason: null };
  }
  const missing = !opts.hasGeminiKey ? "GEMINI_API_KEY not set" : !opts.hasClip ? "no clip uploaded" : null;
  if (missing) {
    return { primary: "frames", runFrames: true, runGemini: false, fallbackReason: missing };
  }
  if (engine === "both") {
    return { primary: "frames", runFrames: true, runGemini: true, fallbackReason: null };
  }
  // gemini: frames only runs if Gemini fails (decided at call time).
  return { primary: "gemini", runFrames: false, runGemini: true, fallbackReason: null };
}

/** Whether the app should upload the clip (reported by the config request). */
export function clipRequired(engine: VideoEngine, hasGeminiKey: boolean): boolean {
  return engine !== "frames" && hasGeminiKey;
}

export function engineConfigFromEnv(get: (k: string) => string | undefined): {
  engine: VideoEngine;
  hasGeminiKey: boolean;
} {
  return {
    engine: selectEngine(get("AI_VIDEO_ENGINE")),
    hasGeminiKey: Boolean((get("GEMINI_API_KEY") ?? "").trim()),
  };
}
