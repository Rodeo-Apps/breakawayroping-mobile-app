/**
 * Gemini video engine (REST, no SDK).
 *
 * Sends the rider's clip as real video so the model sees motion between
 * frames. Configured only by env; nothing here runs unless AI_VIDEO_ENGINE is
 * `gemini` or `both` AND GEMINI_API_KEY is set (see engine.ts).
 *
 *   GEMINI_API_KEY           required for this engine
 *   GEMINI_MODEL             default gemini-3.8-flash
 *   GEMINI_VIDEO_FPS         default 5 (Gemini default is 1; max 24)
 *   GEMINI_MEDIA_RESOLUTION  high (default) | medium | low
 *   GEMINI_FALLBACK_MODEL    default gemini-3.5-flash; tried once when the
 *                            main model answers 503/429 or times out.
 *                            Set to "none" to disable.
 *   GEMINI_TIMEOUT_MS        per-request timeout, default 60000
 *
 * If both models fail, runGeminiVideoAnalysis throws and analyze-video falls
 * back to the frames engine, so the rider still gets a result.
 *
 * `fetch` is injectable so tests never touch the network.
 */
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com";
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.5-flash";
export const DEFAULT_GEMINI_TIMEOUT_MS = 60_000;
export const DEFAULT_GEMINI_FPS = 5;
export const MAX_CLIP_MS = 30_000;
/**
 * Gemini accepts inline requests under 100 MB, but base64 adds a third and the
 * Edge Function holds it all in memory, so clips above this go through the
 * File API instead (same result, streamed upload).
 */
export const INLINE_MAX_BYTES = 20 * 1024 * 1024;

export type MediaResolution = "MEDIA_RESOLUTION_LOW" | "MEDIA_RESOLUTION_MEDIUM" | "MEDIA_RESOLUTION_HIGH";

export type GeminiConfig = {
  apiKey: string;
  model: string;
  fps: number;
  mediaResolution: MediaResolution;
  /** Tried once on 503/429/timeout. Null = no fallback. */
  fallbackModel?: string | null;
  /** Per generateContent request. */
  timeoutMs?: number;
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function parseMediaResolution(value: string | null | undefined): MediaResolution {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "low") return "MEDIA_RESOLUTION_LOW";
  if (v === "medium") return "MEDIA_RESOLUTION_MEDIUM";
  return "MEDIA_RESOLUTION_HIGH";
}

export function parseFps(value: string | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_GEMINI_FPS;
  return Math.min(24, Math.max(0.1, n));
}

export function parseTimeoutMs(value: string | null | undefined): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_GEMINI_TIMEOUT_MS;
  return Math.min(300_000, Math.max(5_000, Math.round(n)));
}

/** Empty -> default; "none"/"off" or same as the main model -> no fallback. */
export function parseFallbackModel(value: string | null | undefined, model: string): string | null {
  const v = String(value ?? "").trim();
  if (["none", "off", "false", "0"].includes(v.toLowerCase())) return null;
  const fallback = v || DEFAULT_GEMINI_FALLBACK_MODEL;
  return fallback === model ? null : fallback;
}

/** Null when GEMINI_API_KEY is missing (the caller falls back to frames). */
export function geminiConfigFromEnv(get: (k: string) => string | undefined): GeminiConfig | null {
  const apiKey = (get("GEMINI_API_KEY") ?? "").trim();
  if (!apiKey) return null;
  const model = (get("GEMINI_MODEL") ?? "").trim() || DEFAULT_GEMINI_MODEL;
  return {
    apiKey,
    model,
    fps: parseFps(get("GEMINI_VIDEO_FPS")),
    mediaResolution: parseMediaResolution(get("GEMINI_MEDIA_RESOLUTION")),
    fallbackModel: parseFallbackModel(get("GEMINI_FALLBACK_MODEL"), model),
    timeoutMs: parseTimeoutMs(get("GEMINI_TIMEOUT_MS")),
  };
}

/** Gemini Duration strings, e.g. 1500 -> "1.5s". */
export function msToDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms)) / 1000;
  return `${Number.isInteger(s) ? s : s.toFixed(3).replace(/0+$/, "")}s`;
}

/**
 * Clamp the window Gemini watches. Solo runs use the default 30 s cap; team
 * videos pass a larger `maxMs` (120 s, see teamEngine.ts).
 */
export function clipWindow(
  startMs?: number | null,
  endMs?: number | null,
  maxMs: number = MAX_CLIP_MS,
): { startMs: number; endMs: number } {
  const cap = Number.isFinite(maxMs) && maxMs > 0 ? Math.round(maxMs) : MAX_CLIP_MS;
  const start = Number.isFinite(startMs) && (startMs as number) > 0 ? Math.round(startMs as number) : 0;
  let end = Number.isFinite(endMs) && (endMs as number) > start ? Math.round(endMs as number) : start + cap;
  if (end - start > cap) end = start + cap;
  return { startMs: start, endMs: end };
}

export type GeminiVideoSource =
  | { inlineBase64: string; mimeType: string }
  | { fileUri: string; mimeType: string };

export function buildGeminiRequest(args: {
  prompt: string;
  schema: Record<string, unknown>;
  video: GeminiVideoSource;
  fps: number;
  mediaResolution: MediaResolution;
  startMs?: number | null;
  endMs?: number | null;
  /** Longest window allowed; default 30 s. */
  maxClipMs?: number;
  maxOutputTokens?: number;
  temperature?: number;
}): Record<string, unknown> {
  const { startMs, endMs } = clipWindow(args.startMs, args.endMs, args.maxClipMs);
  const videoMetadata = {
    fps: args.fps,
    startOffset: msToDuration(startMs),
    endOffset: msToDuration(endMs),
  };
  const videoPart = "inlineBase64" in args.video
    ? { inlineData: { mimeType: args.video.mimeType, data: args.video.inlineBase64 }, videoMetadata }
    : { fileData: { mimeType: args.video.mimeType, fileUri: args.video.fileUri }, videoMetadata };
  return {
    // Video first, then the instructions (Google's recommended order).
    contents: [{ role: "user", parts: [videoPart, { text: args.prompt }] }],
    generationConfig: {
      temperature: args.temperature ?? 0.3,
      maxOutputTokens: args.maxOutputTokens ?? 8192,
      responseMimeType: "application/json",
      responseJsonSchema: args.schema,
      mediaResolution: args.mediaResolution,
    },
  };
}

/** Joined text of the first candidate; throws on blocks / empty output. */
export function extractGeminiText(data: Record<string, unknown>): string {
  const err = data.error as { message?: string } | undefined;
  if (err?.message) throw new Error(`Gemini response error: ${err.message}`);
  const feedback = data.promptFeedback as { blockReason?: string } | undefined;
  if (feedback?.blockReason) throw new Error(`Gemini blocked the request: ${feedback.blockReason}`);
  const candidates = data.candidates as Array<Record<string, unknown>> | undefined;
  const first = Array.isArray(candidates) ? candidates[0] : undefined;
  if (!first) throw new Error("Gemini returned no candidates");
  const parts = ((first.content as { parts?: Array<{ text?: string; thought?: boolean }> } | undefined)?.parts) ?? [];
  const text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
  if (!text) {
    throw new Error(`Gemini returned no text (finishReason=${String(first.finishReason ?? "unknown")})`);
  }
  return text;
}

/** Resumable File API upload; waits until the file is ACTIVE. Returns its URI. */
export async function uploadToFileApi(
  bytes: Uint8Array,
  mimeType: string,
  cfg: Pick<GeminiConfig, "apiKey">,
  fetchImpl: FetchLike = fetch,
  opts: { pollMs?: number; maxPolls?: number } = {},
): Promise<{ uri: string; name: string }> {
  const start = await fetchImpl(`${GEMINI_API_BASE}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      "x-goog-api-key": cfg.apiKey,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Header-Content-Type": mimeType,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: `barrel-run-${Date.now()}` } }),
  });
  if (!start.ok) throw new Error(`Gemini file upload start failed: ${start.status}`);
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (!uploadUrl) throw new Error("Gemini file upload start returned no upload URL");

  const done = await fetchImpl(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
    body: bytes as BodyInit,
  });
  if (!done.ok) throw new Error(`Gemini file upload failed: ${done.status}`);
  let file = ((await done.json()) as { file?: { name?: string; uri?: string; state?: string } }).file ?? {};
  if (!file.name || !file.uri) throw new Error("Gemini file upload returned no file");

  const pollMs = opts.pollMs ?? 2000;
  const maxPolls = opts.maxPolls ?? 30;
  for (let i = 0; file.state !== "ACTIVE"; i++) {
    if (file.state === "FAILED") throw new Error("Gemini could not process the uploaded clip");
    if (i >= maxPolls) throw new Error("Gemini file processing timed out");
    if (pollMs > 0) await new Promise((r) => setTimeout(r, pollMs));
    const res = await fetchImpl(`${GEMINI_API_BASE}/v1beta/${file.name}`, {
      headers: { "x-goog-api-key": cfg.apiKey },
    });
    if (!res.ok) throw new Error(`Gemini file status failed: ${res.status}`);
    file = (await res.json()) as typeof file;
  }
  return { uri: file.uri!, name: file.name! };
}

export type GeminiVideoResult = {
  text: string;
  usage: Record<string, unknown> | null;
  /** The model that actually answered (main or fallback). */
  model: string;
  transport: "inline" | "file_api";
  /** True when the main model failed and the fallback answered. */
  usedFallback: boolean;
};

/** Error from one generateContent attempt; `retryable` = worth trying the fallback model. */
export class GeminiCallError extends Error {
  constructor(message: string, readonly status: number | null, readonly retryable: boolean) {
    super(message);
    this.name = "GeminiCallError";
  }
}

/** One generateContent call with a hard timeout. */
export async function callGenerateContent(
  model: string,
  body: Record<string, unknown>,
  cfg: Pick<GeminiConfig, "apiKey" | "timeoutMs">,
  fetchImpl: FetchLike = fetch,
): Promise<Record<string, unknown>> {
  const timeoutMs = cfg.timeoutMs ?? DEFAULT_GEMINI_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetchImpl(
        `${GEMINI_API_BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );
    } catch (e) {
      if (controller.signal.aborted) {
        throw new GeminiCallError(`Gemini ${model} timed out after ${timeoutMs} ms`, null, true);
      }
      // Network failure: also worth one try on the fallback model.
      throw new GeminiCallError(`Gemini ${model} network error: ${e instanceof Error ? e.message : String(e)}`, null, true);
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error("Gemini API error:", model, res.status, detail.slice(0, 500));
      const retryable = res.status === 503 || res.status === 429 || res.status === 500 || res.status === 504;
      throw new GeminiCallError(`Gemini API request failed: ${res.status}`, res.status, retryable);
    }
    try {
      return (await res.json()) as Record<string, unknown>;
    } catch (e) {
      if (controller.signal.aborted) {
        throw new GeminiCallError(`Gemini ${model} timed out after ${timeoutMs} ms`, null, true);
      }
      throw new GeminiCallError(`Gemini ${model} returned invalid JSON`, res.status, false);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Full call: picks inline vs File API by size, then generateContent. */
export async function runGeminiVideoAnalysis(
  args: {
    bytes: Uint8Array;
    mimeType: string;
    prompt: string;
    schema: Record<string, unknown>;
    startMs?: number | null;
    endMs?: number | null;
    /** Longest window allowed; default 30 s (team videos pass 120 s). */
    maxClipMs?: number;
  },
  cfg: GeminiConfig,
  fetchImpl: FetchLike = fetch,
  uploadOpts?: { pollMs?: number; maxPolls?: number },
): Promise<GeminiVideoResult> {
  if (!args.bytes.byteLength) throw new Error("Gemini clip is empty");
  let video: GeminiVideoSource;
  let transport: GeminiVideoResult["transport"];
  if (args.bytes.byteLength <= INLINE_MAX_BYTES) {
    video = { inlineBase64: encodeBase64(args.bytes), mimeType: args.mimeType };
    transport = "inline";
  } else {
    const file = await uploadToFileApi(args.bytes, args.mimeType, cfg, fetchImpl, uploadOpts);
    video = { fileUri: file.uri, mimeType: args.mimeType };
    transport = "file_api";
  }
  const body = buildGeminiRequest({
    prompt: args.prompt,
    schema: args.schema,
    video,
    fps: cfg.fps,
    mediaResolution: cfg.mediaResolution,
    startMs: args.startMs,
    endMs: args.endMs,
    maxClipMs: args.maxClipMs,
  });
  let model = cfg.model;
  let usedFallback = false;
  let data: Record<string, unknown>;
  try {
    data = await callGenerateContent(model, body, cfg, fetchImpl);
  } catch (e) {
    const fallback = cfg.fallbackModel && cfg.fallbackModel !== cfg.model ? cfg.fallbackModel : null;
    if (!(e instanceof GeminiCallError) || !e.retryable || !fallback) throw e;
    console.warn(`Gemini ${cfg.model} unavailable (${e.message}); retrying once with ${fallback}`);
    model = fallback;
    usedFallback = true;
    // If this also fails, the error goes up and analyze-video uses frames.
    data = await callGenerateContent(model, body, cfg, fetchImpl);
  }
  return {
    text: extractGeminiText(data),
    usage: (data.usageMetadata as Record<string, unknown> | undefined) ?? null,
    model,
    transport,
    usedFallback,
  };
}

/** Video mime type from a storage path (defaults to mp4). */
export function videoMimeFromPath(path: string): string {
  const p = path.toLowerCase();
  if (p.endsWith(".mov")) return "video/quicktime";
  if (p.endsWith(".webm")) return "video/webm";
  if (p.endsWith(".m4v")) return "video/x-m4v";
  return "video/mp4";
}
