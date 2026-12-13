import * as VideoThumbnails from "expo-video-thumbnails";
import * as FileSystem from "expo-file-system/legacy";
import { supabase } from "@/lib/supabase";
import {
  MAX_WALKAROUND_MS,
  MIN_WALKAROUND_MS,
  WALKAROUND_VIEWS,
} from "@/constants/walkaroundViews";
import type {
  BaselineMatch,
  BaselineProgress,
  CreateBaselineInput,
  HorseRiderBaseline,
} from "./types";

const BASELINE_BUCKET = "baseline-captures";
const PLAYBACK_TTL_SECONDS = 60 * 60;

const BASELINE_COLUMNS =
  "id, user_id, horse_id, horse_name, label, horse_height_hands, rider_height_inches, " +
  "status, failure_reason, video_storage_path, frame_paths, view_labels, measurements, " +
  "scale_reference_inches, quality_score, confidence, captured_at, " +
  "recommended_recapture_at, is_active, created_at, updated_at";

const base64ToArrayBuffer = (base64: string): ArrayBuffer => {
  // eslint-disable-next-line no-undef
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

async function readUriBytes(uri: string): Promise<ArrayBuffer> {
  const trimmed = (uri || "").trim();
  if (!trimmed) throw new Error("Empty URI");

  const isLocal =
    trimmed.startsWith("file://") ||
    trimmed.startsWith("content://") ||
    trimmed.startsWith("ph://") ||
    trimmed.startsWith("assets-library://");

  if (isLocal) {
    const b64 = await FileSystem.readAsStringAsync(trimmed, {
      encoding: (FileSystem as any).EncodingType?.Base64 ?? "base64",
    } as any);
    if (!b64) throw new Error("Could not read the capture from the device");
    return base64ToArrayBuffer(b64);
  }

  const response = await fetch(trimmed);
  if (!response.ok) throw new Error(`Could not read the capture (HTTP ${response.status})`);
  return await new Response(await response.blob()).arrayBuffer();
}

/**
 * Reject a clip that cannot produce a usable baseline before we spend an upload
 * on it. A three-second lap is not a lap.
 */
export function validateWalkaroundDuration(durationMs: number | null | undefined): {
  valid: boolean;
  error?: string;
} {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0) {
    // Some pickers do not report duration; the model's quality check is the
    // backstop, so this is not fatal.
    return { valid: true };
  }
  if (durationMs < MIN_WALKAROUND_MS) {
    return {
      valid: false,
      error: `That clip is ${Math.round(durationMs / 1000)}s. Walk the lap slowly — about 20 seconds.`,
    };
  }
  if (durationMs > MAX_WALKAROUND_MS) {
    return {
      valid: false,
      error: "That clip is longer than 90 seconds. One slow lap is all we need.",
    };
  }
  return { valid: true };
}

/**
 * Pull one frame per view out of the walk-around and upload it.
 *
 * Frames are taken at fixed fractions through the clip, which assumes the lap
 * was walked at a roughly even pace. That is what the on-screen instructions
 * ask for, and the model reports which views were usable, so an uneven lap
 * degrades the confidence rather than silently producing wrong numbers.
 */
async function extractAndUploadViews(
  videoUri: string,
  userId: string,
  baselineId: string,
  durationMs: number | null,
  onProgress?: (p: BaselineProgress) => void,
): Promise<{ paths: string[]; labels: string[] }> {
  const paths: string[] = [];
  const labels: string[] = [];
  const total = WALKAROUND_VIEWS.length;

  for (let i = 0; i < total; i++) {
    const view = WALKAROUND_VIEWS[i];
    onProgress?.({ phase: "extracting", ratio: i / total });

    const targetMs = durationMs
      ? Math.min(Math.max(Math.round(durationMs * view.positionFraction), 50), durationMs - 50)
      : i * 2000;

    let thumbUri: string | null = null;
    // Thumbnailing can miss on a given millisecond; nudge and retry before
    // giving up on the view entirely.
    for (const t of [targetMs, targetMs + 150, Math.max(targetMs - 150, 0)]) {
      try {
        const out = await VideoThumbnails.getThumbnailAsync(videoUri, { time: t, quality: 1 });
        if (out?.uri) {
          thumbUri = out.uri;
          break;
        }
      } catch {
        // Try the next offset.
      }
    }
    if (!thumbUri) continue;

    try {
      const bytes = await readUriBytes(thumbUri);
      if (!bytes || bytes.byteLength === 0) continue;

      onProgress?.({ phase: "uploading", ratio: i / total });

      // Path shape matters: the storage policy checks segment 1 is the owner.
      const path = `${userId}/${baselineId}/${String(i).padStart(2, "0")}_${view.id}.jpg`;
      const { data, error } = await supabase.storage
        .from(BASELINE_BUCKET)
        .upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      if (error) continue;

      paths.push(data.path);
      labels.push(view.label);
    } catch {
      // One missing view is survivable; the model reports usable_views.
    }
  }

  if (paths.length < 3) {
    throw new Error(
      "Could not read enough views out of that clip. Re-film the lap, keeping the whole horse in frame.",
    );
  }

  return { paths, labels };
}

/**
 * Capture a baseline end to end: extract the views, upload them, create the
 * row, and kick off analysis.
 *
 * The row is created first and marked `pending`, so a capture that dies partway
 * leaves a visible failed record rather than orphaned files in storage.
 */
export async function createBaseline(
  input: CreateBaselineInput,
  onProgress?: (p: BaselineProgress) => void,
): Promise<HorseRiderBaseline> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error("You must be signed in to capture a baseline");

  const durationCheck = validateWalkaroundDuration(input.videoDurationMs);
  if (!durationCheck.valid) throw new Error(durationCheck.error);

  onProgress?.({ phase: "saving" });
  const { data: created, error: createError } = await supabase
    .from("horse_rider_baselines")
    .insert({
      user_id: userId,
      horse_id: input.horseId ?? null,
      horse_name: input.horseName ?? null,
      label: input.label ?? null,
      horse_height_hands: input.horseHeightHands ?? null,
      rider_height_inches: input.riderHeightInches ?? null,
      status: "pending",
    })
    .select(BASELINE_COLUMNS)
    .single();
  if (createError || !created) {
    throw new Error(createError?.message ?? "Could not start the baseline capture");
  }

  const baseline = created as unknown as HorseRiderBaseline;

  try {
    const { paths, labels } = await extractAndUploadViews(
      input.videoUri,
      userId,
      baseline.id,
      input.videoDurationMs ?? null,
      onProgress,
    );

    const { error: updateError } = await supabase
      .from("horse_rider_baselines")
      .update({ frame_paths: paths, view_labels: labels })
      .eq("id", baseline.id);
    if (updateError) throw new Error(updateError.message);

    onProgress?.({ phase: "analyzing" });
    await analyzeBaseline(baseline.id, paths, labels);

    return (await getBaseline(baseline.id)) ?? baseline;
  } catch (e: any) {
    await supabase
      .from("horse_rider_baselines")
      .update({
        status: "failed",
        failure_reason: String(e?.message ?? e).slice(0, 500),
      })
      .eq("id", baseline.id);
    throw e;
  }
}

/**
 * Thrown when the server says walk-around baselines need Premium. Only happens
 * once credit enforcement is switched on (analyze-baseline returns 403
 * `premium_required`); until then every rider can capture, as today.
 */
export class BaselinePremiumRequiredError extends Error {
  readonly code = "premium_required";
  constructor(message?: string) {
    super(message || "Walk-around baselines are a Premium feature.");
    this.name = "BaselinePremiumRequiredError";
  }
}

/** Run (or re-run) analysis for a capture that is already uploaded. */
export async function analyzeBaseline(
  baselineId: string,
  framePaths?: string[],
  viewLabels?: string[],
): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Not authenticated");

  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const response = await fetch(`${supabaseUrl}/functions/v1/analyze-baseline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      baseline_id: baselineId,
      frame_urls: framePaths,
      view_labels: viewLabels,
    }),
  });

  if (!response.ok) {
    let message = "Baseline analysis failed";
    let code: string | undefined;
    try {
      const data = await response.json();
      message = data?.error || message;
      code = typeof data?.code === "string" ? data.code : undefined;
    } catch {
      // Keep the default.
    }
    if (response.status === 403 && code === "premium_required") {
      throw new BaselinePremiumRequiredError(message);
    }
    throw new Error(message);
  }

  const result = await response.json();
  if (result?.success === false) {
    throw new Error(result?.error || "Baseline analysis failed");
  }
}

export async function getBaseline(id: string): Promise<HorseRiderBaseline | null> {
  const { data, error } = await supabase
    .from("horse_rider_baselines")
    .select(BASELINE_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as unknown as HorseRiderBaseline) ?? null;
}

export async function listBaselines(): Promise<HorseRiderBaseline[]> {
  const { data, error } = await supabase
    .from("horse_rider_baselines")
    .select(BASELINE_COLUMNS)
    .order("captured_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as HorseRiderBaseline[];
}

/** The baseline a run should be measured against, preferring the same horse. */
export async function getActiveBaseline(
  horseId?: string | null,
): Promise<HorseRiderBaseline | null> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return null;

  const { data, error } = await supabase.rpc("get_active_baseline", {
    p_user_id: userId,
    p_horse_id: horseId ?? null,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as HorseRiderBaseline) ?? null;
}

export async function deleteBaseline(id: string): Promise<void> {
  const { error } = await supabase.from("horse_rider_baselines").delete().eq("id", id);
  if (error) throw error;
}

/** Signed URL for one stored view, for showing the capture back to the rider. */
export async function getBaselineFrameUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(BASELINE_BUCKET)
    .createSignedUrl(path, PLAYBACK_TTL_SECONDS);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/** Rank the rider's own baselines against proportions taken from a clip. */
export async function matchBaseline(
  embedding: number[],
  subject: "horse" | "rider" = "horse",
): Promise<BaselineMatch[]> {
  const { data, error } = await supabase.rpc("match_baseline_by_embedding", {
    p_embedding: embedding,
    p_subject: subject,
    p_limit: 5,
  });
  if (error) throw error;
  return (data ?? []) as BaselineMatch[];
}

/** "15.2 hands" is 15 hands 2 inches — 62 inches, not 15.2 × 4. */
export function handsToInches(hands: number | null | undefined): number | null {
  if (typeof hands !== "number" || !Number.isFinite(hands) || hands <= 0) return null;
  const whole = Math.floor(hands);
  // The fractional part is inches, and only 0-3 are meaningful.
  const inches = Math.round((hands - whole) * 10);
  if (inches > 3) return null;
  return whole * 4 + inches;
}

/** Is this baseline old enough to be worth re-shooting? */
export function isBaselineStale(baseline: HorseRiderBaseline): boolean {
  if (!baseline.recommended_recapture_at) return false;
  return new Date(baseline.recommended_recapture_at).getTime() <= Date.now();
}
