/**
 * Engine switch for TEAM videos (analyze-team-video).
 *
 *   AI_TEAM_VIDEO_ENGINE=frames  (default) today's path: still frames -> OpenAI.
 *   AI_TEAM_VIDEO_ENGINE=gemini  the stored team video goes to Gemini as real
 *                                video (up to 120 s); any Gemini problem falls
 *                                back to the frames path.
 *   AI_TEAM_VIDEO_ENGINE=both    run both, store both in
 *                                analysis_engine_comparisons (team_video_id),
 *                                and save the frames result for the team.
 *
 * Separate from AI_VIDEO_ENGINE on purpose: switching solo runs to Gemini
 * never changes team analysis, and the reverse. Unknown or empty values mean
 * `frames`. Gemini settings (GEMINI_API_KEY, GEMINI_MODEL, ...) are shared.
 */
import { selectEngine, type VideoEngine } from "./engine.ts";
import { clipWindow, type FetchLike } from "./gemini.ts";

export const TEAM_VIDEOS_BUCKET = "team-videos";
/** Team videos can be up to 120 s (NewVideoReviewScreen videoMaxDuration). */
export const TEAM_MAX_CLIP_MS = 120_000;
/**
 * Largest team video sent to Gemini. The Edge Function holds the whole file
 * in memory, so anything bigger is analysed with frames instead.
 */
export const TEAM_GEMINI_MAX_BYTES = 100 * 1024 * 1024;

export function teamEngineConfigFromEnv(get: (k: string) => string | undefined): {
  engine: VideoEngine;
  hasGeminiKey: boolean;
} {
  return {
    engine: selectEngine(get("AI_TEAM_VIDEO_ENGINE")),
    hasGeminiKey: Boolean((get("GEMINI_API_KEY") ?? "").trim()),
  };
}

const STORAGE_MARKERS = ["/storage/v1/object/public/", "/storage/v1/object/sign/"];

/**
 * Object path of a team video inside the `team-videos` bucket. Prefers
 * storage_path; falls back to a legacy video_url (full storage URL or bare
 * path). Anything pointing at another bucket or an external site -> null.
 */
export function teamVideoObjectPath(row: {
  storage_path?: string | null;
  video_url?: string | null;
}): string | null {
  const clean = (p: string) => p.replace(/^\/+/, "").split("?")[0];
  const sp = typeof row.storage_path === "string" ? row.storage_path.trim() : "";
  if (sp && !sp.startsWith("http")) return clean(sp) || null;
  const url = typeof row.video_url === "string" ? row.video_url.trim() : "";
  if (!url) return null;
  for (const marker of STORAGE_MARKERS) {
    const at = url.indexOf(marker);
    if (at === -1) continue;
    const rest = url.slice(at + marker.length).split("?")[0];
    const slash = rest.indexOf("/");
    if (slash <= 0) return null;
    if (rest.slice(0, slash) !== TEAM_VIDEOS_BUCKET) return null;
    return decodeURIComponent(rest.slice(slash + 1)) || null;
  }
  if (url.startsWith("http")) return null;
  return clean(url) || null;
}

/** Whole video, capped at 120 s. Unknown duration -> first 120 s. */
export function teamClipWindow(durationMs?: number | null): { startMs: number; endMs: number } {
  const d = typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs > 0 ? durationMs : null;
  return clipWindow(0, d, TEAM_MAX_CLIP_MS);
}

/**
 * Download a video from a (signed) URL, refusing anything above `maxBytes`
 * without reading it all into memory.
 */
export async function fetchVideoBytesCapped(
  url: string,
  maxBytes: number = TEAM_GEMINI_MAX_BYTES,
  fetchImpl: FetchLike = fetch,
): Promise<Uint8Array> {
  const res = await fetchImpl(url);
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Team video download failed: ${res.status}`);
  }
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Team video too large for Gemini (${declared} bytes > ${maxBytes})`);
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`Team video too large for Gemini (${buf.byteLength} bytes > ${maxBytes})`);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Team video too large for Gemini (> ${maxBytes} bytes)`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  if (!out.byteLength) throw new Error("Team video is empty");
  return out;
}

/** Row for analysis_engine_comparisons when AI_TEAM_VIDEO_ENGINE=both. */
export function buildTeamComparisonRow(args: {
  teamVideoId: string;
  userId: string;
  framesModel: string;
  geminiModel: string;
  framesResult: Record<string, unknown> | null;
  geminiResult: Record<string, unknown> | null;
  framesError: string | null;
  geminiError: string | null;
  framesMs: number | null;
  geminiMs: number | null;
  geminiUsage: Record<string, unknown> | null;
  videoPath: string | null;
}): Record<string, unknown> {
  return {
    video_analysis_id: null,
    team_video_id: args.teamVideoId,
    user_id: args.userId,
    primary_engine: "frames",
    frames_model: args.framesModel,
    gemini_model: args.geminiModel,
    frames_result: args.framesResult,
    gemini_result: args.geminiResult,
    frames_error: args.framesError,
    gemini_error: args.geminiError,
    frames_ms: args.framesMs,
    gemini_ms: args.geminiMs,
    gemini_usage: args.geminiUsage,
    // Team videos live in `team-videos`, not `run-clips`; prefix keeps it unambiguous.
    clip_storage_path: args.videoPath ? `${TEAM_VIDEOS_BUCKET}/${args.videoPath}` : null,
  };
}
