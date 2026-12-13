import { requireOptionalNativeModule } from 'expo';
import { CLIP_SHORT_SIDE, computeClipWindow, isTrimFlagOn, type ClipWindow } from './clipWindow';

/**
 * On-device trim (EXPO_PUBLIC_ON_DEVICE_TRIM, default off).
 *
 * Uses the local Expo module in modules/clip-trim (AVAssetExportSession on iOS,
 * Media3 Transformer on Android). That module only exists in a native build
 * made after it was added; in Expo Go or an older build it is missing and
 * trimClipForUpload returns null, so the caller uploads the original file as
 * before. Any trim error also returns null.
 */
type NativeClipTrim = {
  trim(
    uri: string,
    startMs: number,
    endMs: number,
    maxShortSide: number,
  ): Promise<{ uri: string; size: number; startMs: number; endMs: number }>;
  deleteFile(uri: string): Promise<boolean>;
};

let cached: NativeClipTrim | null | undefined;
function nativeModule(): NativeClipTrim | null {
  if (cached === undefined) {
    try {
      cached = requireOptionalNativeModule<NativeClipTrim>('BarrelClipTrim');
    } catch {
      cached = null;
    }
  }
  return cached;
}

export function isOnDeviceTrimEnabled(): boolean {
  return isTrimFlagOn(process.env.EXPO_PUBLIC_ON_DEVICE_TRIM);
}

export function isOnDeviceTrimAvailable(): boolean {
  return nativeModule() !== null;
}

export type TrimmedClip = {
  uri: string;
  size: number;
  /** Window kept, in ms of the ORIGINAL video. */
  window: ClipWindow;
  /** Length of the trimmed file in ms (offsets for the server start at 0). */
  durationMs: number;
};

export async function trimClipForUpload(
  localUri: string,
  durationMs: number | null | undefined,
  turnWindowsMs?: ReadonlyArray<readonly [number, number]> | null,
  log?: (stage: string, details?: Record<string, unknown>) => void,
): Promise<TrimmedClip | null> {
  if (!isOnDeviceTrimEnabled()) return null;
  const native = nativeModule();
  if (!native) {
    log?.('clip.trim.unavailable');
    return null;
  }
  const window = computeClipWindow(durationMs, turnWindowsMs);
  try {
    const started = Date.now();
    const out = await native.trim(localUri, window.startMs, window.endMs, CLIP_SHORT_SIDE);
    if (!out?.uri || !(out.size > 0)) {
      log?.('clip.trim.empty');
      if (out?.uri) void native.deleteFile(out.uri).catch(() => undefined);
      return null;
    }
    log?.('clip.trim.ok', { ...window, size: out.size, ms: Date.now() - started });
    return { uri: out.uri, size: out.size, window, durationMs: window.endMs - window.startMs };
  } catch (e: any) {
    log?.('clip.trim.failed', { error: e?.message || String(e) });
    return null;
  }
}

/** Removes a trimmed file from the cache; never throws. */
export async function deleteTrimmedClip(uri: string | null | undefined): Promise<void> {
  if (!uri) return;
  try {
    await nativeModule()?.deleteFile(uri);
  } catch {
    // cache cleanup only
  }
}
