import { supabase } from "@/lib/supabase";
import { getVideoFrameUrls } from "@/utils/videoUpload";
import type {
  BatchStatus,
  TeamVideo,
  TeamVideoBatch,
  VideoTagInput,
} from "./types";

const TEAM_VIDEOS_BUCKET = "team-videos";
const MAX_REVIEW_VIDEOS = 20;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;

/** Local file still in this app session, so analysis can extract frames. */
const localSources = new Map<string, { uri: string; durationMs: number | null }>();

export function rememberTeamVideoSource(
  videoId: string,
  uri: string,
  durationMs: number | null,
) {
  localSources.set(videoId, { uri, durationMs });
}

export function hasTeamVideoSource(videoId: string) {
  return localSources.has(videoId);
}

const BATCH_COLUMNS =
  "id, team_id, uploaded_by, batch_name, upload_date, status, total_videos, processed_videos, created_at, updated_at";
const VIDEO_COLUMNS =
  "id, batch_id, team_id, rider_id, video_url, storage_path, horse_name, event_type, drill_name, upload_date, duration, status, frame_paths, created_at, updated_at";

/** How long a playback link stays valid. Long enough to watch, short enough to leak harmlessly. */
const PLAYBACK_URL_TTL_SECONDS = 60 * 60;

/** Read a local file URI into an ArrayBuffer for storage upload. */
async function readUriBytes(uri: string): Promise<ArrayBuffer> {
  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error(`Failed to read local video (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  return await new Response(blob).arrayBuffer();
}

/**
 * Upload one local video to the team-videos bucket.
 *
 * The bucket is private (migration 098), so the object path is what matters —
 * playback needs a signed URL. The path shape `<user>/<team>/<file>` is load
 * bearing: the storage read policy pulls the team id out of segment 2.
 */
async function uploadTeamVideoFile(
  uri: string,
  userId: string,
  teamId: string,
): Promise<{ url: string; path: string }> {
  const fileExt = (uri.split(".").pop() || "mp4").toLowerCase();
  const ext = ["mp4", "mov", "m4v"].includes(fileExt) ? fileExt : "mp4";
  const contentType =
    ext === "mov" ? "video/quicktime" : ext === "m4v" ? "video/x-m4v" : "video/mp4";

  const arrayBuffer = await readUriBytes(uri);
  if (arrayBuffer.byteLength > MAX_VIDEO_BYTES) {
    throw new Error("Each video must be under 250 MB. Trim it and try again.");
  }
  const fileName = `${userId}/${teamId}/${Date.now()}_${Math.random()
    .toString(36)
    .slice(2)}.${ext}`;

  let data: { path: string } | null = null;
  let error: { message: string } | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await supabase.storage
      .from(TEAM_VIDEOS_BUCKET)
      .upload(fileName, arrayBuffer, { contentType, upsert: attempt > 1 });
    data = result.data;
    error = result.error;
    if (!error && data) break;
  }
  if (error || !data) throw new Error(`Video upload failed: ${error?.message ?? "unknown error"}`);

  // Kept for older clients that still read video_url; it will not resolve
  // without a session, which is the point.
  const { data: urlData } = supabase.storage
    .from(TEAM_VIDEOS_BUCKET)
    .getPublicUrl(data.path);

  return { url: urlData?.publicUrl ?? data.path, path: data.path };
}

/**
 * A short-lived signed URL for playback. Falls back to the legacy public URL
 * for rows uploaded before storage_path existed.
 */
export async function getTeamVideoPlaybackUrl(video: {
  storage_path?: string | null;
  video_url?: string | null;
}): Promise<string | null> {
  if (video.storage_path) {
    const { data, error } = await supabase.storage
      .from(TEAM_VIDEOS_BUCKET)
      .createSignedUrl(video.storage_path, PLAYBACK_URL_TTL_SECONDS);
    if (!error && data?.signedUrl) return data.signedUrl;
  }
  return video.video_url ?? null;
}

export type CreateBatchProgress = {
  index: number;
  total: number;
  phase: "uploading" | "saving";
};

/**
 * Create a batch and upload + tag every selected video. Videos start as
 * `pending`; the caller (or startBatchAnalysis) then triggers AI analysis.
 */
export async function createBatchWithVideos(params: {
  teamId: string;
  batchName: string;
  videos: VideoTagInput[];
  onProgress?: (p: CreateBatchProgress) => void;
}): Promise<{ batch: TeamVideoBatch; videos: TeamVideo[] }> {
  const { teamId, batchName, videos, onProgress } = params;
  if (videos.length === 0) throw new Error("Add at least one video to the batch");
  if (videos.length > MAX_REVIEW_VIDEOS) {
    throw new Error("A review can include at most 20 videos");
  }
  if (videos.some((v) => !v.rider_id)) {
    throw new Error("Tag each video with a rider");
  }

  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error("You must be signed in to upload videos");

  // 1. Create the batch row first (status uploading).
  const { data: batchRow, error: batchError } = await supabase
    .from("team_video_batches")
    .insert({
      team_id: teamId,
      uploaded_by: userId,
      batch_name: batchName,
      status: "uploading",
      total_videos: videos.length,
      processed_videos: 0,
    })
    .select(BATCH_COLUMNS)
    .single();
  if (batchError) throw batchError;
  const batch = batchRow as TeamVideoBatch;

  // 2. Upload each file + insert team_videos row.
  const inserted: TeamVideo[] = [];
  try {
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      onProgress?.({ index: i, total: videos.length, phase: "uploading" });
      const uploaded = await uploadTeamVideoFile(v.uri, userId, teamId);

      onProgress?.({ index: i, total: videos.length, phase: "saving" });
      const { data: videoRow, error: videoError } = await supabase
        .from("team_videos")
        .insert({
          batch_id: batch.id,
          team_id: teamId,
          rider_id: v.rider_id ?? null,
          video_url: uploaded.url,
          storage_path: uploaded.path,
          horse_name: v.horse_name ?? null,
          event_type: v.event_type ?? null,
          drill_name: v.drill_name ?? null,
          duration: v.duration ?? null,
          status: "pending",
        })
        .select(VIDEO_COLUMNS)
        .single();
      if (videoError) throw videoError;
      inserted.push(videoRow as TeamVideo);
    }
  } catch (uploadError) {
    // Mark batch failed but keep whatever uploaded successfully.
    await supabase
      .from("team_video_batches")
      .update({ status: "failed", total_videos: inserted.length })
      .eq("id", batch.id);
    throw uploadError;
  }

  // 3. Flip batch to processing (analysis kicks off next).
  await supabase
    .from("team_video_batches")
    .update({ status: "processing", total_videos: inserted.length })
    .eq("id", batch.id);

  return { batch: { ...batch, status: "processing", total_videos: inserted.length }, videos: inserted };
}

/**
 * Trigger AI analysis for a single team video: extract frames client-side and
 * call the analyze-team-video edge function.
 */
export async function analyzeTeamVideo(params: {
  videoId: string;
  videoUriForFrames: string;
  videoDurationMs?: number | null;
}): Promise<void> {
  const { videoId, videoUriForFrames, videoDurationMs } = params;

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Not authenticated");
  const userId = session.user.id;

  // Extract + upload key frames (reuses the proven CR run-analysis pipeline).
  const { frameUrls, frameTimesMs, framePaths, turnWindowsMs } = await getVideoFrameUrls(
    videoUriForFrames,
    userId,
    videoDurationMs ?? null,
  );

  const { error: frameSaveError } = await supabase
    .from("team_videos")
    .update({ frame_paths: framePaths })
    .eq("id", videoId);
  if (frameSaveError) throw frameSaveError;

  await invokeTeamVideoAnalysis({
    accessToken: session.access_token,
    videoId,
    frameUrls,
    frameTimesMs,
    turnWindowsMs,
    videoDurationMs,
  });
}

async function invokeTeamVideoAnalysis(params: {
  accessToken: string;
  videoId: string;
  frameUrls?: string[];
  frameTimesMs?: number[];
  turnWindowsMs?: [number, number][];
  videoDurationMs?: number | null;
}) {
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const response = await fetch(`${supabaseUrl}/functions/v1/breakaway-analyze-team-video`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      video_id: params.videoId,
      frame_urls: params.frameUrls,
      frame_times_ms: params.frameTimesMs,
      turn_windows_ms: params.turnWindowsMs,
      video_duration_ms:
        typeof params.videoDurationMs === "number" && params.videoDurationMs > 0
          ? Math.round(params.videoDurationMs)
          : null,
    }),
  });

  if (!response.ok) {
    let message = "Unknown error";
    try {
      const data = await response.json();
      message = data?.error || data?.message || JSON.stringify(data);
    } catch {
      try {
        message = await response.text();
      } catch {
        // ignore
      }
    }
    throw new Error(`Team video analysis failed (${response.status}): ${message}`);
  }
}

/**
 * Re-run analysis for a video whose frames are already in storage.
 * Used when the coach left the app after upload and came back.
 */
export async function resumeTeamVideoAnalysis(videoId: string): Promise<void> {
  const local = localSources.get(videoId);
  if (local) {
    await analyzeTeamVideo({
      videoId,
      videoUriForFrames: local.uri,
      videoDurationMs: local.durationMs,
    });
    return;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Not authenticated");

  await invokeTeamVideoAnalysis({
    accessToken: session.access_token,
    videoId,
  });
}

// ---- Reads ----

export async function listBatches(teamId: string): Promise<TeamVideoBatch[]> {
  const { data, error } = await supabase
    .from("team_video_batches")
    .select(BATCH_COLUMNS)
    .eq("team_id", teamId)
    .order("upload_date", { ascending: false });
  if (error) throw error;
  return (data || []) as TeamVideoBatch[];
}

export async function getBatch(batchId: string): Promise<TeamVideoBatch | null> {
  const { data, error } = await supabase
    .from("team_video_batches")
    .select(BATCH_COLUMNS)
    .eq("id", batchId)
    .maybeSingle();
  if (error) throw error;
  return (data as TeamVideoBatch | null) || null;
}

export async function listBatchVideos(batchId: string): Promise<TeamVideo[]> {
  const { data, error } = await supabase
    .from("team_videos")
    .select(VIDEO_COLUMNS)
    .eq("batch_id", batchId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []) as TeamVideo[];
}

export async function updateVideoTags(
  videoId: string,
  tags: Partial<
    Pick<TeamVideo, "rider_id" | "horse_name" | "event_type" | "drill_name">
  >,
): Promise<void> {
  const { error } = await supabase
    .from("team_videos")
    .update(tags)
    .eq("id", videoId);
  if (error) throw error;
}

export async function updateBatchStatus(
  batchId: string,
  status: BatchStatus,
): Promise<void> {
  const { error } = await supabase
    .from("team_video_batches")
    .update({ status })
    .eq("id", batchId);
  if (error) throw error;
}

export async function deleteBatch(batchId: string): Promise<void> {
  const { error } = await supabase
    .from("team_video_batches")
    .delete()
    .eq("id", batchId);
  if (error) throw error;
}
