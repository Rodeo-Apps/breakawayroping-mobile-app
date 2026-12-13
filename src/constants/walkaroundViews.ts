/**
 * The walk-around capture: one slow lap of a standing horse and rider, filmed
 * head to hoof, from which we take eight evenly spaced views.
 *
 * Why a lap rather than a single photo: one angle cannot separate a genuinely
 * short-backed horse from a horse standing at a slight angle to the camera.
 * Eight views round the circle make the proportions recoverable and the
 * measurement far less sensitive to where the person filming happened to stand.
 */

export type WalkaroundView = {
  /** Stored on the capture so the model knows which angle it is looking at. */
  id: string;
  label: string;
  /** Fraction through the clip where this view should fall. */
  positionFraction: number;
};

/**
 * Starting at the horse's left side, walking clockwise around the pair.
 * Fractions are offset slightly from 0 and 1 so the first and last frames miss
 * the phone being raised and lowered.
 */
export const WALKAROUND_VIEWS: readonly WalkaroundView[] = [
  { id: "left", label: "Left side", positionFraction: 0.04 },
  { id: "left_front", label: "Left front three-quarter", positionFraction: 0.17 },
  { id: "front", label: "Front", positionFraction: 0.3 },
  { id: "right_front", label: "Right front three-quarter", positionFraction: 0.43 },
  { id: "right", label: "Right side", positionFraction: 0.55 },
  { id: "right_rear", label: "Right rear three-quarter", positionFraction: 0.68 },
  { id: "rear", label: "Rear", positionFraction: 0.81 },
  { id: "left_rear", label: "Left rear three-quarter", positionFraction: 0.94 },
] as const;

/** Shortest clip we will accept. Below this the lap is too fast to be steady. */
export const MIN_WALKAROUND_MS = 12_000;
/** Longest clip worth keeping. A slow lap is fine; a five-minute one is not. */
export const MAX_WALKAROUND_MS = 90_000;

/** What the rider is told before they film. Order matters — this is the script. */
export const WALKAROUND_INSTRUCTIONS: readonly string[] = [
  "Stand the horse square on flat, level ground.",
  "Rider mounted, sitting normally, feet in the stirrups, reins loose.",
  "Frame the top of the rider's head to the bottom of the hooves, and keep it that way.",
  "Hold the phone upright at roughly the horse's chest height.",
  "Walk one slow lap around the pair, about 20 seconds. Do not zoom.",
  "Even daylight. Avoid hard shadows across the horse and a busy background.",
];

/** Why we ask for the height — worth saying, because it looks like busywork. */
export const HEIGHT_EXPLAINER =
  "Your horse's height is the one real measurement we need. Everything the camera sees is a proportion; this is what turns those into inches, so the app can tell you a run was sixteen inches off the barrel instead of just 'tight'.";
