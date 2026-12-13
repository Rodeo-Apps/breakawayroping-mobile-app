/**
 * Pure helpers for the on-device clip trim (no React Native imports, so the
 * logic is unit-tested with Deno: supabase/functions/_shared/clipWindow.test.ts).
 */

/** Matches MAX_CLIP_MS on the server: the model watches at most 30 s. */
export const MAX_CLIP_MS = 30_000;
/** Short side of the uploaded clip (720p). */
export const CLIP_SHORT_SIDE = 720;
/** Lead-in before the first turn and run home after the last, when turn windows are known. */
const LEAD_IN_MS = 3_000;
const RUN_HOME_MS = 4_000;

export type ClipWindow = { startMs: number; endMs: number };

/** EXPO_PUBLIC_ON_DEVICE_TRIM: only "true" / "1" / "on" / "yes" turn it on. Default off. */
export function isTrimFlagOn(raw: string | undefined | null): boolean {
  return ['true', '1', 'on', 'yes'].includes(String(raw ?? '').trim().toLowerCase());
}

/**
 * The part of the video to keep, at most `maxMs` long.
 *
 * - Short videos (<= maxMs) keep everything; they are still re-encoded to 720p.
 * - With turn windows, the window covers first turn - lead-in .. last turn + run
 *   home; if that is longer than maxMs it is centred on the turns.
 * - Without them, the window is centred on the middle of the video, where the
 *   turn prior (30 % / 51 % / 71 % of the clip) puts the run.
 * - Unknown duration: the first maxMs (native trim clamps to the real end).
 */
export function computeClipWindow(
  durationMs: number | null | undefined,
  turnWindowsMs?: ReadonlyArray<readonly [number, number]> | null,
  maxMs: number = MAX_CLIP_MS,
): ClipWindow {
  const cap = Number.isFinite(maxMs) && maxMs > 0 ? Math.round(maxMs) : MAX_CLIP_MS;
  const dur =
    typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
      ? Math.round(durationMs)
      : null;
  if (!dur) return { startMs: 0, endMs: cap };
  if (dur <= cap) return { startMs: 0, endMs: dur };

  const valid = (turnWindowsMs ?? []).filter(
    ([a, b]) => Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= 0,
  );
  let desiredStart: number;
  let desiredEnd: number;
  if (valid.length > 0) {
    const first = Math.min(...valid.map(([a, b]) => Math.min(a, b)));
    const last = Math.max(...valid.map(([a, b]) => Math.max(a, b)));
    desiredStart = first - LEAD_IN_MS;
    desiredEnd = last + RUN_HOME_MS;
  } else {
    desiredStart = dur / 2;
    desiredEnd = dur / 2;
  }

  // Centre the run in the window (when the run is longer than the cap this keeps
  // the middle of it, i.e. the turns), then keep the window inside the video.
  const centred = (desiredStart + desiredEnd) / 2 - cap / 2;
  const start = Math.min(Math.max(Math.round(centred), 0), dur - cap);
  return { startMs: start, endMs: start + cap };
}
