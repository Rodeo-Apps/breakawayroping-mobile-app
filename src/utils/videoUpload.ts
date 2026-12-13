import * as VideoThumbnails from 'expo-video-thumbnails';
import { supabase } from '../lib/supabase';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { deleteTrimmedClip, trimClipForUpload } from './clipTrim';
import { MAX_CLIP_MS } from './clipWindow';

const vlog = (stage: string, details?: Record<string, unknown>) => {
  // Intentionally avoids secrets/tokens; pass only safe identifiers/metadata.
  if (details) console.log(`[video] ${stage}`, details);
  else console.log(`[video] ${stage}`);
};

const base64ToArrayBuffer = (base64: string): ArrayBuffer => {
  // eslint-disable-next-line no-undef
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes.buffer;
};

const readUriBytes = async (uri: string): Promise<ArrayBuffer> => {
  const trimmed = (uri || '').trim();
  if (!trimmed) {
    throw new Error('Empty URI');
  }
  const isLocalLike =
    trimmed.startsWith('file://') ||
    trimmed.startsWith('content://') ||
    trimmed.startsWith('ph://') ||
    trimmed.startsWith('assets-library://');

  if (isLocalLike) {
    const b64 = await FileSystem.readAsStringAsync(trimmed, {
      encoding: (FileSystem as any).EncodingType?.Base64 ?? 'base64',
    } as any);
    if (!b64) throw new Error('Failed to read local file bytes');
    return base64ToArrayBuffer(b64);
  }

  const response = await fetch(trimmed);
  if (!response.ok) {
    throw new Error(`Failed to fetch URI bytes (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  return await new Response(blob).arrayBuffer();
};

export interface VideoUploadProgress {
  loaded: number;
  total: number;
  percentage: number;
}

export interface UploadedVideo {
  url: string;
  path: string;
  size: number;
  duration?: number;
}

export type UploadVideoAsset = {
  uri: string;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  duration?: number | null;
};

export type CreateVideoAnalysisParams = {
  asset: UploadVideoAsset;
  userId: string;
  runId?: string;
};

export type CreateVideoAnalysisResult = {
  videoUrl: string;
  analysisId: string;
};

export type RunVideoAnalysisParams = {
  videoUrl: string;
  videoId: string;
  userId: string;
  /** Optional run_id for linking analysis to a run. */
  runId?: string;
  /** Local or remote URI for frame extraction. */
  videoUriForFrames?: string;
  /** Video length in milliseconds (e.g. from ImagePicker). Used to scale keyframe times. */
  videoDurationMs?: number | null;
  /** Horse in the run, so the server compares against that horse's baseline. */
  horseId?: string | null;
};

/** Server answered 402: no analyses left this month and no pack credits. */
export class NoAnalysisCreditsError extends Error {
  readonly code = 'no_credits';
  readonly credits: unknown;
  constructor(message: string, credits?: unknown) {
    super(message);
    this.credits = credits;
  }
}

const MAX_VIDEO_SIZE = 100 * 1024 * 1024;

export async function uploadVideo(
  asset: UploadVideoAsset,
  userId: string
): Promise<UploadedVideo> {
  vlog('upload.start', {
    userId,
    uri: asset?.uri,
    fileName: asset?.fileName ?? null,
    fileSize: asset?.fileSize ?? null,
    mimeType: asset?.mimeType ?? null,
    duration: asset?.duration ?? null,
  });

  if (!asset || !asset.uri || typeof asset.uri !== 'string') {
    throw new Error('No valid video asset was provided for upload.');
  }

  const uri = asset.uri.trim();
  if (!uri) {
    throw new Error('The selected video has an invalid URI.');
  }

  const allowedMimeTypes = ['video/mp4', 'video/quicktime', 'video/x-m4v'];
  if (asset.mimeType && !allowedMimeTypes.includes(asset.mimeType)) {
    throw new Error('Unsupported video type. Please select an MP4, MOV, or M4V file.');
  }

  if (asset.fileSize && asset.fileSize > MAX_VIDEO_SIZE) {
    throw new Error('Video is too large. Please choose a file under 100MB.');
  }

  const fileInfo = await FileSystem.getInfoAsync(uri);

  if (!fileInfo.exists) {
    throw new Error('Video file does not exist');
  }

  const resolvedSize = asset.fileSize ?? fileInfo.size ?? null;
  if (resolvedSize && resolvedSize > MAX_VIDEO_SIZE) {
    throw new Error(`Video size exceeds maximum allowed size of ${MAX_VIDEO_SIZE / (1024 * 1024)}MB`);
  }

  const fileExt = uri.split('.').pop()?.toLowerCase() || 'mp4';
  const originalName =
    asset.fileName?.replace(/[^a-zA-Z0-9._-]/g, '_') || `video_${Date.now()}.${fileExt}`;

  const contentType = asset.mimeType || 'video/mp4';
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase configuration missing');
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    throw new Error('Not authenticated');
  }
  const storageOwnerId = session.user.id;
  if (storageOwnerId !== userId) {
    vlog('upload.user_mismatch', { providedUserId: userId, sessionUserId: storageOwnerId });
  }
  const filePathBase = `${storageOwnerId}/${Date.now()}_${originalName}`;
  const makeAttemptPath = (attempt: number) => {
    if (attempt <= 1) return filePathBase;
    const lastDot = filePathBase.lastIndexOf('.');
    if (lastDot > -1) {
      const ext = filePathBase.slice(lastDot + 1).toLowerCase();
      if (['mp4', 'mov', 'm4v'].includes(ext)) {
        const stem = filePathBase.slice(0, lastDot);
        return `${stem}.a${attempt}.${ext}`;
      }
    }
    return `${filePathBase}.a${attempt}`;
  };

  vlog('upload.pre_storage', {
    uri,
    fileExt,
    filePath: filePathBase,
    fileSize: resolvedSize ?? undefined,
    contentType,
  });

  const sleep = async (ms: number) =>
    await new Promise((resolve) => setTimeout(resolve, ms));

  const readLocalBytes = async (): Promise<ArrayBuffer> => {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`Failed to read local file (HTTP ${response.status})`);
    }
    const blob = await response.blob();
    const ab = await new Response(blob).arrayBuffer();
    return ab;
  };

  const normalizeStoragePath = (path: string): string => {
    if (!path) return path;
    if (path.startsWith('run-videos/')) return path.slice('run-videos/'.length);
    if (path.startsWith('/run-videos/')) return path.slice('/run-videos/'.length);
    if (path.startsWith('/')) return path.slice(1);
    return path;
  };

  const parseListedObjectSize = (file: any): number => {
    const parseSize = (value: unknown): number | undefined => {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string') {
        const n = Number(value);
        if (Number.isFinite(n)) return n;
      }
      return undefined;
    };
    return (
      parseSize(file?.metadata?.size) ??
      parseSize(file?.size) ??
      parseSize(file?.metadata?.contentLength) ??
      parseSize(file?.metadata?.length) ??
      0
    );
  };

  /** Fallback when `info()` is unavailable or errors (e.g. older self-hosted storage). */
  const verifyObjectSizeViaList = async (normalizedPath: string): Promise<number> => {
    const slash = normalizedPath.lastIndexOf('/');
    const dir = slash > -1 ? normalizedPath.slice(0, slash) : '';
    const fileName = slash > -1 ? normalizedPath.slice(slash + 1) : normalizedPath;
    const { data, error } = await supabase.storage
      .from('run-videos')
      .list(dir, { limit: 100, search: fileName });
    if (error) {
      throw new Error(`Could not verify uploaded file: ${error.message}`);
    }
    const file = (data || []).find((f: any) => f?.name === fileName) as any;
    if (!file) return 0;
    return parseListedObjectSize(file);
  };

  const verifyObjectSize = async (path: string): Promise<number> => {
    const normalizedPath = normalizeStoragePath(path);
    const { data: infoData, error: infoError } = await supabase.storage
      .from('run-videos')
      .info(normalizedPath);

    if (!infoError && infoData) {
      const n = infoData.size;
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) return n;
    }

    try {
      return await verifyObjectSizeViaList(normalizedPath);
    } catch (listErr) {
      if (infoError) {
        throw new Error(
          `Could not verify uploaded file: ${infoError.message}`
        );
      }
      throw listErr;
    }
  };

  const verifyObjectSizeWithBackoff = async (path: string): Promise<number> => {
    // Storage metadata can lag briefly; poll a few times before concluding 0-byte.
    const waits = [0, 400, 1000, 2200, 4500, 8000];
    let last = 0;
    for (const w of waits) {
      if (w > 0) await sleep(w);
      last = await verifyObjectSize(path);
      if (last > 0) return last;
    }
    return last;
  };

  let uploadedPath = filePathBase;
  let verifiedSize = 0;
  const preferFilesystemUpload = Platform.OS === 'ios';

  // Strategy 1: Supabase JS Blob upload with retry.
  if (!preferFilesystemUpload) for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const attemptPath = makeAttemptPath(attempt);
      const bytes = await readLocalBytes();
      vlog('upload.storage_upload.start', {
        bucket: 'run-videos',
        filePath: attemptPath,
        method: 'supabase_bytes',
        contentType,
        attempt,
        byteLength: bytes.byteLength,
      });
      if (!bytes || bytes.byteLength === 0) {
        throw new Error('Local video bytes resolved to 0.');
      }

      const { data, error } = await supabase.storage
        .from('run-videos')
        .upload(attemptPath, bytes, {
          contentType,
          upsert: false,
        });

      if (error) {
        throw new Error(error.message);
      }
      if (!data?.path) {
        throw new Error('Storage did not return uploaded file path.');
      }
      uploadedPath = normalizeStoragePath(data.path || attemptPath);
      verifiedSize = await verifyObjectSizeWithBackoff(uploadedPath);
      vlog('upload.storage_upload.verify', { path: uploadedPath, attempt, verifiedSize });

      if (verifiedSize > 0) {
        break;
      }
      if (attempt < 3) {
        await sleep(250 * attempt);
      }
    } catch (e: any) {
      vlog('upload.storage_upload.attempt_failed', {
        method: 'supabase_bytes',
        attempt,
        error: e?.message || String(e),
      });
      if (attempt < 3) {
        await sleep(350 * attempt);
        continue;
      }
    }
  }

  // Strategy 2: Fallback to direct file upload via FileSystem.
  if (verifiedSize === 0) {
    const fsAttempts = preferFilesystemUpload ? 3 : 2;
    const fsAttemptOffset = preferFilesystemUpload ? 1 : 100;
    for (let attempt = 1; attempt <= fsAttempts; attempt++) {
      try {
        const attemptPath = makeAttemptPath(fsAttemptOffset + attempt);
        const uploadUrl = `${supabaseUrl}/storage/v1/object/run-videos/${attemptPath}`;
        vlog('upload.storage_upload.start', {
          bucket: 'run-videos',
          filePath: attemptPath,
          method: 'filesystem_binary',
          contentType,
          attempt,
        });
        const uploadRes = await FileSystem.uploadAsync(uploadUrl, uri, {
          httpMethod: 'POST',
          uploadType: (FileSystem as any).FileSystemUploadType?.BINARY_CONTENT ?? 0,
          sessionType: preferFilesystemUpload
            ? (FileSystem as any).FileSystemSessionType?.BACKGROUND ?? 0
            : (FileSystem as any).FileSystemSessionType?.FOREGROUND ?? 1,
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            apikey: supabaseAnonKey,
            'Content-Type': contentType,
            'x-upsert': 'false',
            Accept: 'application/json',
            'Accept-Encoding': 'identity',
          },
        } as any);

        if (uploadRes.status < 200 || uploadRes.status >= 300) {
          throw new Error(
            `Upload failed (${uploadRes.status}): ${uploadRes.body || 'Unknown upload error'}`
          );
        }

        try {
          const parsed = uploadRes.body ? JSON.parse(uploadRes.body) : null;
          uploadedPath = normalizeStoragePath(parsed?.Key || parsed?.path || attemptPath);
        } catch {
          uploadedPath = normalizeStoragePath(attemptPath);
        }
        verifiedSize = await verifyObjectSizeWithBackoff(uploadedPath);
        vlog('upload.storage_upload.verify', { path: uploadedPath, attempt, verifiedSize });
        if (verifiedSize > 0) {
          break;
        }
        if (attempt < fsAttempts) {
          await sleep(400 * attempt);
        }
      } catch (e: any) {
        // iOS can report "cannot parse response" even when the upload reached server.
        try {
          const candidatePath = normalizeStoragePath(
            makeAttemptPath(fsAttemptOffset + attempt)
          );
          const salvageSize = await verifyObjectSizeWithBackoff(candidatePath);
          vlog('upload.storage_upload.salvage_check', {
            method: 'filesystem_binary',
            attempt,
            path: candidatePath,
            verifiedSize: salvageSize,
          });
          if (salvageSize > 0) {
            verifiedSize = salvageSize;
            uploadedPath = candidatePath;
            vlog('upload.storage_upload.salvaged', {
              method: 'filesystem_binary',
              attempt,
              path: candidatePath,
              verifiedSize: salvageSize,
            });
            break;
          }
        } catch {
          // continue normal error path
        }
        vlog('upload.storage_upload.attempt_failed', {
          method: 'filesystem_binary',
          attempt,
          error: e?.message || String(e),
        });
        if (attempt < fsAttempts) {
          await sleep(500 * attempt);
          continue;
        }
      }
    }
  }

  if (verifiedSize === 0) {
    throw new Error(
      'Upload failed: video object size is 0 bytes after retries. Please check network stability and try again.'
    );
  }

  vlog('upload.storage_upload.ok', {
    path: uploadedPath,
    verifiedSize,
  });
  const { data: urlData } = supabase.storage
    .from('run-videos')
    .getPublicUrl(uploadedPath);

  vlog('upload.complete', { publicUrl: urlData.publicUrl, path: uploadedPath });
  return {
    url: urlData.publicUrl,
    path: uploadedPath,
    size: verifiedSize || resolvedSize || 0,
    duration: asset.duration ?? undefined,
  };
}

export async function uploadVideoAndCreateAnalysis({
  asset,
  userId,
  runId,
}: CreateVideoAnalysisParams): Promise<CreateVideoAnalysisResult> {
  vlog('analysis_record.create.start', { userId, runId: runId ?? null });
  const uploadedVideo = await uploadVideo(asset, userId);

  const durationSeconds =
    typeof asset.duration === 'number' ? asset.duration / 1000 : null;

  vlog('analysis_record.insert.start', {
    userId,
    runId: runId ?? null,
    videoUrl: uploadedVideo.url,
    durationSeconds,
  });
  const { data, error } = await supabase
    .from('video_analyses')
    .insert({
      user_id: userId,
      run_id: runId || null,
      video_url: uploadedVideo.url,
      analysis_status: 'pending',
      video_duration_seconds: durationSeconds,
    })
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to create video analysis record.');
  }

  vlog('analysis_record.insert.ok', { analysisId: data.id });
  return { videoUrl: uploadedVideo.url, analysisId: data.id };
}

export async function runVideoAnalysis({
  videoUrl,
  videoId,
  userId,
  runId,
  videoUriForFrames,
  videoDurationMs,
  horseId,
}: RunVideoAnalysisParams): Promise<any> {
  vlog('analysis.start', {
    videoId,
    userId,
    runId: runId ?? null,
    hasLocalUri: Boolean(videoUriForFrames),
    videoDurationMs: videoDurationMs ?? null,
  });
  await supabase
    .from('video_analyses')
    .update({ analysis_status: 'processing' })
    .eq('id', videoId)
    .eq('user_id', userId);

  try {
    const result = await analyzeVideo(
      videoUrl,
      runId,
      videoId,
      videoUriForFrames,
      videoDurationMs,
      horseId,
    );

    if (!result?.success) {
      throw new Error('AI analysis failed.');
    }

    vlog('analysis.complete', { videoId, success: true });
    return result;
  } catch (error) {
    vlog('analysis.failed', { videoId, error: (error as any)?.message || String(error) });
    await supabase
      .from('video_analyses')
      .update({ analysis_status: 'failed' })
      .eq('id', videoId)
      .eq('user_id', userId);
    throw error;
  }
}

export async function deleteVideo(path: string): Promise<void> {
  const { error } = await supabase.storage
    .from('run-videos')
    .remove([path]);

  if (error) {
    throw new Error(`Delete failed: ${error.message}`);
  }
}

const RUN_VIDEOS_PUBLIC_PATH_MARKER = '/storage/v1/object/public/run-videos/';

/** Resolve object path in `run-videos` from a Supabase public object URL. */
export function runVideoStoragePathFromPublicUrl(videoUrl: string): string | null {
  if (!videoUrl || typeof videoUrl !== 'string') return null;
  const u = videoUrl.trim();
  const idx = u.indexOf(RUN_VIDEOS_PUBLIC_PATH_MARKER);
  if (idx === -1) return null;
  return decodeURIComponent(
    u.slice(idx + RUN_VIDEOS_PUBLIC_PATH_MARKER.length).split('?')[0],
  );
}

const STORAGE_REMOVE_CHUNK = 50;

export async function removeVideoFramesStorage(paths: string[]): Promise<void> {
  const unique = [...new Set(paths.filter((p) => typeof p === 'string' && p.trim()))];
  if (unique.length === 0) return;
  for (let i = 0; i < unique.length; i += STORAGE_REMOVE_CHUNK) {
    const chunk = unique.slice(i, i + STORAGE_REMOVE_CHUNK);
    const { error } = await supabase.storage.from('video-frames').remove(chunk);
    if (error) {
      throw new Error(`Failed to delete analysis frames: ${error.message}`);
    }
  }
}

/**
 * Deletes extracted frames (video-frames) then the source video (run-videos).
 * Safe if `analysisFramePaths` is empty (e.g. legacy rows): still removes the video when URL matches.
 */
export async function deleteVideoAnalysisStorage(params: {
  videoUrl: string;
  analysisFramePaths?: string[] | null;
}): Promise<void> {
  const framePaths = params.analysisFramePaths?.filter(Boolean) ?? [];
  if (framePaths.length > 0) {
    await removeVideoFramesStorage(framePaths);
  }

  const videoPath = runVideoStoragePathFromPublicUrl(params.videoUrl);
  if (videoPath) {
    await deleteVideo(videoPath);
  }
}

/** Reference pattern (~12s run) — scaled when video duration is known (milliseconds). */
const BASE_FRAME_TIMES_MS = [
  100, 1500, 2500, 3000, 3500, 5000, 5500, 6000, 6500, 7000, 8500, 9500, 10000, 10500,
  12000,
];

const REFERENCE_DURATION_MS = 12000;

/** Build monotonic sample times in ms from total video length. */
export function buildScaledFrameTimesMs(
  videoDurationMs: number | null | undefined,
): number[] {
  const dur =
    typeof videoDurationMs === 'number' &&
    Number.isFinite(videoDurationMs) &&
    videoDurationMs >= 2000
      ? Math.floor(videoDurationMs)
      : null;
  if (!dur) {
    return [...BASE_FRAME_TIMES_MS];
  }
  const scale = dur / REFERENCE_DURATION_MS;
  const scaled = BASE_FRAME_TIMES_MS.map((t) => {
    const raw = Math.round(t * scale);
    return Math.min(Math.max(raw, 50), Math.max(dur - 50, 50));
  });
  for (let i = 1; i < scaled.length; i++) {
    if (scaled[i] <= scaled[i - 1]) {
      scaled[i] = Math.min(scaled[i - 1] + 80, Math.max(dur - 50, scaled[i - 1] + 1));
    }
  }
  return scaled;
}

/**
 * Where the three turns sit in a barrel run, as a fraction of total clip length.
 *
 * Even sampling across the whole clip spends most of its frames on the
 * straightaways, which is why analyses talk about "posture" in the abstract
 * instead of what happened at the second barrel. A cloverleaf is three short
 * turns separated by long runs: cluster the frames on the turns and the same
 * fifteen images carry far more of what a coach needs to see.
 *
 * These proportions are a prior, not a measurement — a genuine turn detector
 * needs motion analysis we do not run on device. When the caller knows the real
 * turn windows (a coach scrubbing to them, or a future detector) they can pass
 * them in and these are ignored.
 */
const TURN_CENTRE_FRACTIONS = [0.3, 0.51, 0.71] as const;
/** Half-width of each turn cluster, as a fraction of clip length. */
const TURN_SPREAD_FRACTION = 0.045;
/** Frames spent on each turn. */
const FRAMES_PER_TURN = 4;
/**
 * Context frames: start of the run and the straightaway into the third barrel.
 * The run home (0.88) is added separately. 3 turns x 4 + 2 + 1 = 15, which is
 * exactly MAX_ANALYSIS_FRAMES — with three context fractions the plan had 16
 * frames and the cap silently dropped the run-home frame (the latest one).
 */
const CONTEXT_FRACTIONS = [0.04, 0.61] as const;
/** Frames sent to the model per analysis (server caps at the same number). */
export const MAX_ANALYSIS_FRAMES = 15;

export type TurnWindowMs = [number, number];

export type FramePlan = {
  /** Sample times in ms, ascending and de-duplicated. */
  timesMs: number[];
  /** The turn windows the plan assumed, for the model prompt. */
  turnWindowsMs: TurnWindowMs[];
};

/**
 * Frame times clustered on the three turns.
 *
 * `explicitTurnWindows` wins when supplied. Otherwise the windows come from
 * TURN_CENTRE_FRACTIONS. Very short clips fall back to even sampling, because
 * the proportions stop meaning anything below a few seconds.
 */
export function buildTurnClusteredFrameTimesMs(
  videoDurationMs: number | null | undefined,
  explicitTurnWindows?: TurnWindowMs[],
): FramePlan {
  const dur =
    typeof videoDurationMs === 'number' &&
    Number.isFinite(videoDurationMs) &&
    videoDurationMs >= 4000
      ? Math.floor(videoDurationMs)
      : null;

  if (!dur) {
    return { timesMs: buildScaledFrameTimesMs(videoDurationMs), turnWindowsMs: [] };
  }

  const clamp = (ms: number) => Math.min(Math.max(Math.round(ms), 50), dur - 50);

  const windows: TurnWindowMs[] =
    explicitTurnWindows && explicitTurnWindows.length > 0
      ? explicitTurnWindows.map(
          ([a, b]) => [clamp(Math.min(a, b)), clamp(Math.max(a, b))] as TurnWindowMs,
        )
      : TURN_CENTRE_FRACTIONS.map((centre) => {
          const half = dur * TURN_SPREAD_FRACTION;
          return [clamp(dur * centre - half), clamp(dur * centre + half)] as TurnWindowMs;
        });

  const times: number[] = [];

  // Turn frames first — these are the ones worth spending on.
  for (const [start, end] of windows) {
    const span = Math.max(end - start, 1);
    for (let i = 0; i < FRAMES_PER_TURN; i++) {
      times.push(clamp(start + (span * i) / (FRAMES_PER_TURN - 1)));
    }
  }

  // Then enough context to place the turns in the run.
  for (const fraction of CONTEXT_FRACTIONS) {
    times.push(clamp(dur * fraction));
  }
  times.push(clamp(dur * 0.88));

  // Ascending, and never two frames so close together that the thumbnailer
  // returns the same image twice.
  const minGapMs = 80;
  const sorted = [...times].sort((a, b) => a - b);
  const spaced: number[] = [];
  for (const t of sorted) {
    if (spaced.length === 0 || t - spaced[spaced.length - 1] >= minGapMs) {
      spaced.push(t);
    }
  }

  return { timesMs: spaced, turnWindowsMs: windows };
}

export type VideoFrameExtractionResult = {
  frameUrls: string[];
  /** Wall-clock ms in source video for each uploaded frame (same order as frameUrls). */
  frameTimesMs: number[];
  /** Storage object paths in `video-frames` (for deletion with the analysis). */
  framePaths: string[];
  /** Turn windows the sampling assumed; passed to the model as context. */
  turnWindowsMs: TurnWindowMs[];
};

/** Extract keyframes from video and upload to storage. */
/**
 * BreakawayRoping frame plan. A breakaway run lasts ~2-5 s, so the barrel
 * turn-cluster prior does not apply. With optional rider marks ("left the box"
 * and "catch", in ms) we take 3 context frames (box and score), 8 dense frames
 * across the throw window and 4 after the catch (string break and stop).
 * Without marks we sample evenly with extra density through the middle of the
 * clip, where the throw and catch usually sit. Same 15-frame cap, 80 ms gap.
 */
export function buildBreakawayFrameTimesMs(
  durationMs: number | null | undefined,
  marks?: { startMs?: number | null; catchMs?: number | null },
): number[] {
  const dur = typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  if (dur < 1500) return buildScaledFrameTimesMs(dur || null).slice(0, MAX_ANALYSIS_FRAMES);
  const clamp = (t: number) => Math.min(Math.max(0, Math.round(t)), Math.max(0, Math.round(dur) - 50));
  const out: number[] = [];
  const start = marks?.startMs ?? null;
  const caught = marks?.catchMs ?? null;
  if (start != null && caught != null && caught > start) {
    const pre = Math.max(0, start - 1200);
    for (let i = 0; i < 3; i++) out.push(pre + ((start - pre) * i) / 2);
    for (let i = 1; i <= 8; i++) out.push(start + ((caught - start) * i) / 8);
    const post = Math.min(dur, caught + 2500);
    for (let i = 1; i <= 4; i++) out.push(caught + ((post - caught) * i) / 4);
  } else {
    // 3 early context, 9 dense through 25-85% of the clip, 3 late.
    [0.04, 0.12, 0.2].forEach((f) => out.push(dur * f));
    for (let i = 0; i < 9; i++) out.push(dur * (0.25 + (0.6 * i) / 8));
    [0.9, 0.95, 0.99].forEach((f) => out.push(dur * f));
  }
  const sorted = Array.from(new Set(out.map(clamp))).sort((a, b) => a - b);
  const spaced: number[] = [];
  for (const t of sorted) {
    if (spaced.length === 0 || t - spaced[spaced.length - 1] >= 80) spaced.push(t);
  }
  return spaced.slice(0, MAX_ANALYSIS_FRAMES);
}

export async function getVideoFrameUrls(
  videoUri: string,
  userId: string,
  videoDurationMs?: number | null,
): Promise<VideoFrameExtractionResult> {
  vlog('frames.extract.start', { userId, videoUri, videoDurationMs: videoDurationMs ?? null });
  const getThumbnailWithFallback = async (
    uri: string,
    primaryTimeMs: number,
  ): Promise<string> => {
    const candidates =
      primaryTimeMs === 0
        ? [100, 250, 500, 1000, 0]
        : [primaryTimeMs, primaryTimeMs + 120, Math.max(primaryTimeMs - 120, 0)];
    let lastError: any;
    for (const t of candidates) {
      try {
        const out = await VideoThumbnails.getThumbnailAsync(uri, {
          time: t,
          quality: 0.95,
        });
        if (out?.uri) return out.uri;
      } catch (e: any) {
        lastError = e;
      }
    }
    throw lastError || new Error('Could not extract thumbnail');
  };

  const framePlan = { timesMs: buildBreakawayFrameTimesMs(videoDurationMs), turnWindowsMs: [] as TurnWindowMs[] };
  const frameTimes = framePlan.timesMs;
  const urls: string[] = [];
  const timesMs: number[] = [];
  const paths: string[] = [];
  const timestamp = Date.now();
  let successCount = 0;
  const maxFrames = MAX_ANALYSIS_FRAMES;

  for (let i = 0; i < Math.min(frameTimes.length, maxFrames); i++) {
    const targetMs = frameTimes[i];
    try {
      const thumbUri = await getThumbnailWithFallback(videoUri, targetMs);
      if (!thumbUri) {
        if (successCount > 0) {
          continue;
        }
        console.warn(`Failed to extract frame at ${targetMs}ms`);
        continue;
      }

      const arrayBuffer = await readUriBytes(thumbUri);
      if (!arrayBuffer || arrayBuffer.byteLength === 0) {
        if (successCount > 0) {
          continue;
        }
        console.warn(`Failed to read thumbnail bytes at ${targetMs}ms`);
        continue;
      }

      const fileName = `${userId}/frames/${timestamp}_${i}_${targetMs}ms_${Math.random().toString(36).substring(7)}.jpg`;

      const { data, error } = await supabase.storage
        .from('video-frames')
        .upload(fileName, arrayBuffer, {
          contentType: 'image/jpeg',
          upsert: false,
        });

      if (error) {
        if (successCount >= 10) {
          console.warn(`Error uploading frame ${i}, but we have enough frames already`);
          continue;
        }
        console.warn(`Error uploading frame ${i}:`, error);
        continue;
      }

      if (!data) {
        if (successCount > 0) {
          continue;
        }
        console.warn(`No data returned for frame ${i}`);
        continue;
      }

      const { data: urlData } = supabase.storage
        .from('video-frames')
        .getPublicUrl(data.path);

      if (urlData?.publicUrl) {
        urls.push(urlData.publicUrl);
        timesMs.push(targetMs);
        paths.push(data.path);
        successCount++;
      }
    } catch (e: any) {
      console.error(`Error extracting frame at ${targetMs}ms:`, e);
      if (i === 0 && urls.length === 0) {
        throw new Error(`Failed to extract first frame: ${e?.message || 'Unknown error'}`);
      }
      if (successCount >= 15) {
        console.log(`Stopping frame extraction after ${successCount} successful frames`);
        break;
      }
    }
  }

  if (urls.length === 0) {
    throw new Error('Could not extract any frames from video. Please ensure the video is accessible.');
  }

  vlog('frames.extract.complete', {
    extracted: urls.length,
    targeted: Math.min(frameTimes.length, maxFrames),
  });
  return {
    frameUrls: urls,
    frameTimesMs: timesMs,
    framePaths: paths,
    turnWindowsMs: framePlan.turnWindowsMs,
  };
}

export async function analyzeVideo(
  videoUrl: string,
  runId?: string,
  videoId?: string,
  /** Local or remote URI for frame extraction. Uses videoUrl if not provided. */
  videoUriForFrames?: string,
  /** Total video length in ms; scales keyframe extraction across the full clip. */
  videoDurationMs?: number | null,
  /** Horse in the run (per-horse baseline). */
  horseId?: string | null,
): Promise<any> {
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;

  if (!supabaseUrl) {
    throw new Error('Supabase configuration missing');
  }

  const { data: { session } } = await supabase.auth.getSession();

  if (!session) {
    throw new Error('Not authenticated');
  }

  let frameUrls: string[] = [];
  let frameTimesMs: number[] = [];
  let clip: UploadedClip | null = null;
  let tempLocalVideoUri: string | null = null;
  /** Android: copy `content://` picks to a private file so frame extraction targets the correct clip. */
  let androidContentLocalUri: string | null = null;
  try {
    const uriToUse = (videoUriForFrames || videoUrl || '').trim();
    let uriForFrames = uriToUse;

    const isRemote =
      uriToUse.startsWith('http://') || uriToUse.startsWith('https://');
    if (isRemote) {
      const cacheDir = FileSystem.cacheDirectory;
      if (!cacheDir) {
        throw new Error('Could not access local cache for frame extraction.');
      }
      const extMatch = uriToUse.toLowerCase().match(/\.([a-z0-9]+)(\?|$)/);
      const ext = extMatch?.[1] || 'mp4';
      const localPath = `${cacheDir}analysis_src_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      vlog('frames.remote_download.start', { videoId: videoId || null });
      const dl = await FileSystem.downloadAsync(uriToUse, localPath, {
        sessionType: (FileSystem as any).FileSystemSessionType?.FOREGROUND ?? 1,
      } as any);
      if (dl.status < 200 || dl.status >= 300) {
        throw new Error(`Could not download video for analysis (HTTP ${dl.status}).`);
      }
      const info = await FileSystem.getInfoAsync(localPath);
      const size = info?.exists ? (info as any).size : 0;
      vlog('frames.remote_download.ok', { status: dl.status, size });
      if (!size || size <= 0) {
        throw new Error('Downloaded video is empty.');
      }
      tempLocalVideoUri = localPath;
      uriForFrames = localPath;
    } else if (
      Platform.OS === 'android' &&
      uriForFrames.startsWith('content://')
    ) {
      const cacheDir = FileSystem.cacheDirectory;
      if (!cacheDir) {
        throw new Error('Could not access local cache for frame extraction.');
      }
      const extGuess =
        uriForFrames.toLowerCase().match(/\.([a-z0-9]+)(\?|#|$)/)?.[1] || 'mp4';
      const ext = ['mp4', 'mov', 'm4v'].includes(extGuess) ? extGuess : 'mp4';
      const dest = `${cacheDir}analysis_content_src_${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${ext}`;
      vlog('frames.android_content_copy.start', { videoId: videoId || null });
      await FileSystem.copyAsync({ from: uriForFrames, to: dest });
      const copiedInfo = await FileSystem.getInfoAsync(dest);
      const copiedSize = copiedInfo?.exists ? (copiedInfo as any).size : 0;
      if (!copiedSize || copiedSize <= 0) {
        throw new Error('Could not copy selected video for analysis (empty file).');
      }
      androidContentLocalUri = dest;
      uriForFrames = dest;
      vlog('frames.android_content_copy.ok', { size: copiedSize });
    }

    const extracted = await getVideoFrameUrls(
      uriForFrames,
      session.user.id,
      videoDurationMs,
    );
    frameUrls = extracted.frameUrls;
    frameTimesMs = extracted.frameTimesMs;

    // Only when the server runs a whole-video engine (AI_VIDEO_ENGINE=gemini|both)
    // does it ask for the clip. Default (frames) = no extra upload, as today.
    clip = await uploadClipIfRequired(
      supabaseUrl,
      session.access_token,
      session.user.id,
      uriForFrames,
      videoDurationMs,
      extracted.turnWindowsMs,
    );

    if (videoId && extracted.framePaths.length > 0) {
      const { error: persistErr } = await supabase
        .from('video_analyses')
        .update({ analysis_frame_paths: extracted.framePaths })
        .eq('id', videoId)
        .eq('user_id', session.user.id);
      if (persistErr) {
        vlog('analysis.frame_paths_persist.warn', {
          error: persistErr.message,
          videoId,
        });
      }
    }
  } catch (error: any) {
    throw new Error(
      `Failed to extract video frames: ${error?.message || 'Please ensure the video is accessible.'}`
    );
  } finally {
    if (tempLocalVideoUri) {
      try {
        await FileSystem.deleteAsync(tempLocalVideoUri, { idempotent: true });
      } catch {
        // ignore cleanup failures
      }
    }
    if (androidContentLocalUri) {
      try {
        await FileSystem.deleteAsync(androidContentLocalUri, { idempotent: true });
      } catch {
        // ignore cleanup failures
      }
    }
  }

  vlog('edge.call.start', {
    run_id: runId || null,
    video_id: videoId || null,
    frame_count: frameUrls.length,
    video_duration_ms: videoDurationMs ?? null,
  });

  const response = await fetch(
    `${supabaseUrl}/functions/v1/analyze-video`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        video_url: videoUrl,
        frame_urls: frameUrls,
        frame_times_ms: frameTimesMs,
        video_duration_ms:
          typeof videoDurationMs === 'number' &&
          Number.isFinite(videoDurationMs) &&
          videoDurationMs > 0
            ? Math.round(videoDurationMs)
            : null,
        run_id: runId,
        video_id: videoId,
        ...(horseId ? { horse_id: horseId } : {}),
        ...(clip
          ? {
              clip_path: clip.path,
              clip_start_ms: clip.startMs,
              clip_end_ms: clip.endMs,
            }
          : {}),
      }),
    }
  ).finally(() => {
    // The clip is only needed for this one call; never keep a private copy.
    if (clip) {
      void supabase.storage.from(CLIP_BUCKET).remove([clip.path]).catch(() => undefined);
    }
  });

  if (!response.ok) {
    let errorMessage: string | undefined;
    try {
      const errorData = await response.json();
      if (response.status === 402 && errorData?.code === 'no_credits') {
        throw new NoAnalysisCreditsError(
          errorData?.error ||
            "You've used all your AI analyses for this month. Get a credit pack or upgrade to keep going.",
          errorData?.credits,
        );
      }
      errorMessage =
        errorData?.error || errorData?.message || JSON.stringify(errorData);
    } catch (parseOrCreditError) {
      if (parseOrCreditError instanceof NoAnalysisCreditsError) {
        throw parseOrCreditError;
      }
      // If response isn't valid JSON, fall back to plain text.
      try {
        errorMessage = await response.text();
      } catch {
        errorMessage = undefined;
      }
    }

    throw new Error(
      `Video analysis failed (${response.status}): ${errorMessage || 'Unknown error'}`
    );
  }

  const out = await response.json();
  vlog('edge.call.ok', { video_id: videoId || null, success: Boolean(out?.success) });
  return out;
}

const CLIP_BUCKET = 'run-clips';

type UploadedClip = {
  path: string;
  /** Offsets inside the uploaded file that the server should show the model. */
  startMs: number;
  endMs: number;
  trimmed: boolean;
};

/**
 * Asks analyze-video whether it needs the clip and, if so, uploads it to the
 * private run-clips bucket under the user's folder. Any failure returns null:
 * the server then simply uses the frames, exactly as today.
 *
 * With EXPO_PUBLIC_ON_DEVICE_TRIM on (and a native build that includes
 * modules/clip-trim), the clip is first cut to at most 30 s around the run and
 * re-encoded at 720p; offsets then cover the whole trimmed file. Otherwise, or
 * if the trim fails, the original file is uploaded (up to MAX_VIDEO_SIZE) and
 * the server limits the model to the first 30 s, exactly as before.
 */
async function uploadClipIfRequired(
  supabaseUrl: string,
  accessToken: string,
  userId: string,
  localUri: string,
  videoDurationMs?: number | null,
  turnWindowsMs?: ReadonlyArray<readonly [number, number]>,
): Promise<UploadedClip | null> {
  let trimmedUri: string | null = null;
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/analyze-video`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'config' }),
    });
    if (!res.ok) return null;
    const cfg = await res.json();
    if (!cfg?.clip_required) return null;

    // Off by default; returns null (=> original upload) when the flag is off,
    // the native module is missing (Expo Go / older build) or the trim fails.
    const trimmed = await trimClipForUpload(localUri, videoDurationMs, turnWindowsMs, vlog);
    trimmedUri = trimmed?.uri ?? null;
    const uploadUri = trimmed?.uri ?? localUri;

    const info = await FileSystem.getInfoAsync(uploadUri);
    const size = info?.exists ? (info as any).size ?? 0 : 0;
    if (!size || size > MAX_VIDEO_SIZE) {
      vlog('clip.skip', { size, trimmed: Boolean(trimmed) });
      return null;
    }
    const ext = trimmed
      ? 'mp4'
      : (localUri.toLowerCase().match(/\.([a-z0-9]+)(\?|#|$)/)?.[1] ?? 'mp4').replace('m4v', 'mp4');
    const safeExt = ['mp4', 'mov'].includes(ext) ? ext : 'mp4';
    const path = `${userId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
    const bytes = await readUriBytes(uploadUri);
    const { error } = await supabase.storage.from(CLIP_BUCKET).upload(path, bytes, {
      contentType: safeExt === 'mov' ? 'video/quicktime' : 'video/mp4',
      upsert: false,
    });
    if (error) {
      vlog('clip.upload.failed', { error: error.message });
      return null;
    }
    vlog('clip.upload.ok', { path, size, trimmed: Boolean(trimmed) });
    if (trimmed) {
      return { path, startMs: 0, endMs: trimmed.durationMs, trimmed: true };
    }
    const endMs =
      typeof videoDurationMs === 'number' && Number.isFinite(videoDurationMs) && videoDurationMs > 0
        ? Math.min(Math.round(videoDurationMs), MAX_CLIP_MS)
        : MAX_CLIP_MS;
    return { path, startMs: 0, endMs, trimmed: false };
  } catch (e: any) {
    vlog('clip.upload.error', { error: e?.message || String(e) });
    return null;
  } finally {
    // The trimmed file is a temporary cache copy; the original is never touched.
    if (trimmedUri) void deleteTrimmedClip(trimmedUri);
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const validateVideoFile = (
  uri: string
): { valid: boolean; error?: string } => {
  if (!uri || typeof uri !== 'string') {
    return {
      valid: false,
      error: 'No video file was selected.',
    };
  }

  const trimmedUri = uri.trim();

  if (!trimmedUri) {
    return {
      valid: false,
      error: 'The selected video file is invalid.',
    };
  }

  const supportedExtensions = ['mp4', 'mov', 'm4v'];
  const extensionMatch = trimmedUri
    .toLowerCase()
    .match(/\.([a-z0-9]+)(\?|$)/);
  const fileExtension = extensionMatch?.[1];

  if (!fileExtension) {
    return {
      valid: false,
      error: 'Could not determine the video file type. Please choose an MP4, MOV, or M4V file.',
    };
  }

  if (!supportedExtensions.includes(fileExtension)) {
    return {
      valid: false,
      error: 'Unsupported video format. Please choose an MP4, MOV, or M4V file.',
    };
  }

  const isLikelySupportedUri =
    trimmedUri.startsWith('file://') ||
    trimmedUri.startsWith('content://') ||
    trimmedUri.startsWith('ph://') ||
    trimmedUri.startsWith('assets-library://') ||
    trimmedUri.startsWith('http://') ||
    trimmedUri.startsWith('https://');

  if (!isLikelySupportedUri) {
    return {
      valid: false,
      error: 'Unsupported video source. Please choose a video from your device library.',
    };
  }

  return { valid: true };
};
