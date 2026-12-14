/**
 * BreakawayRoping discipline config for the shared AI Analysis engine.
 *
 * Everything sport-specific lives here: the gate rule, run phases, coded
 * fault taxonomy, the run_outcome schema, prompt text, calibrated distance
 * keys and the scale reference. The engine modules (_shared/*) stay
 * discipline-neutral so other Rodeoapps.pro apps plug in their own config.
 */
import type { DisciplineCheck, DetectedEvent } from "../disciplineGate.ts";

export const DISCIPLINE_KEY = "breakaway_roping" as const;
export const APP_KEY = "breakaway_roping" as const;
export const DISCIPLINE_LABEL = "breakaway roping";

/** Size reference for premium distance metrics: the horse's declared height in hands (1 hand = 4 in). */
export const SCALE_REFERENCE = { kind: "horse_height_hands", inputUnit: "hands", inchesPerUnit: 4 } as const;

export const PHASES = [
  "box_and_start",
  "barrier_and_score",
  "rate_and_position",
  "swing_and_delivery",
  "catch_and_string_break",
  "horse_stop",
  "rider_position",
] as const;

/**
 * Breakaway gate on top of the model's evidence:
 * accept only a mounted single roper on a calf with a rope; reject tie-down
 * (rider leaves the horse), team roping (second roper), steer wrestling,
 * barrel racing (no cattle) and roughstock. A mounted flagger alone is fine.
 */
export function evaluateBreakawayEvidence(c: DisciplineCheck, labelled: DetectedEvent): {
  verdict: "accepted" | "other_event" | "unclear";
  detected: DetectedEvent;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (c.rider_leaves_horse) reasons.push("the rider leaves the horse during the run");
  if (c.second_roper_visible) reasons.push("a second roper is throwing a rope");
  if (c.barrels_visible && !c.cattle_visible) reasons.push("barrels are visible and there is no calf");
  const disqualified = reasons.length > 0;

  if (labelled === "breakaway_roping" && !disqualified) {
    if (!c.cattle_visible) return { verdict: "unclear", detected: "unclear", reasons: ["no calf is visible in the frames"] };
    if (!c.rope_visible) return { verdict: "unclear", detected: "unclear", reasons: ["the throw is not visible in the frames"] };
    return { verdict: "accepted", detected: "breakaway_roping", reasons: [] };
  }
  if (c.rider_leaves_horse && c.cattle_visible && c.rope_visible) return { verdict: "other_event", detected: "tie_down_roping", reasons };
  if (c.rider_leaves_horse && c.cattle_visible) return { verdict: "other_event", detected: "steer_wrestling", reasons };
  if (c.second_roper_visible) return { verdict: "other_event", detected: "team_roping", reasons };
  if (c.barrels_visible && !c.cattle_visible) return { verdict: "other_event", detected: "barrel_racing", reasons };
  if (labelled === "unclear" || labelled === "not_rodeo" || labelled === "other_horse_activity" || labelled === "breakaway_roping") {
    return { verdict: "unclear", detected: "unclear", reasons: reasons.length ? reasons : ["the frames do not clearly show a breakaway run"] };
  }
  return { verdict: "other_event", detected: labelled, reasons };
}

/** Coded breakaway faults, version 1. Mirrored in SQL fault_categories (discipline = breakaway_roping). */
export const FAULT_TAXONOMY_VERSION = 1;
export const FAULTS: { code: string; phase: string; label: string }[] = [
  { code: "barrier_broken", phase: "start", label: "Broke the barrier" },
  { code: "late_start", phase: "start", label: "Late out of the box" },
  { code: "horse_anticipates_box", phase: "start", label: "Horse anticipates / won't stand in the box" },
  { code: "overran_calf", phase: "position", label: "Overran the calf" },
  { code: "too_far_back", phase: "position", label: "Too far back when throwing" },
  { code: "wrong_side_or_angle", phase: "position", label: "Wrong side or angle on the calf" },
  { code: "horse_ducked_off", phase: "position", label: "Horse ducked off" },
  { code: "late_or_slow_swing", phase: "delivery", label: "Late or slow swing" },
  { code: "loop_too_small", phase: "delivery", label: "Loop too small" },
  { code: "loop_too_big", phase: "delivery", label: "Loop too big" },
  { code: "flat_or_closed_loop", phase: "delivery", label: "Flat or closed loop" },
  { code: "reaching_throw", phase: "delivery", label: "Reached / threw too far" },
  { code: "missed_loop", phase: "catch", label: "Missed loop" },
  { code: "illegal_catch", phase: "catch", label: "Illegal catch (leg, belly, flank, tail)" },
  { code: "string_broken_by_hand", phase: "catch", label: "String broken by hand" },
  { code: "rope_did_not_release", phase: "catch", label: "Rope did not break away from the horn" },
  { code: "rope_dragged_or_early_slack", phase: "catch", label: "Dragged rope / slack too early" },
  { code: "weak_or_late_stop", phase: "stop", label: "Weak or late stop" },
  { code: "horse_stopped_before_catch", phase: "stop", label: "Horse stopped before the catch" },
  { code: "rider_off_balance", phase: "rider", label: "Rider off balance" },
  { code: "rider_stands_or_leans_early", phase: "rider", label: "Rider stands or leans early" },
  { code: "other", phase: "other", label: "Other" },
];
export const FAULT_CODES = FAULTS.map((f) => f.code);

/** Maps the app's scoring-engine penalty codes (src/lib/scoring/breakawayroping) to fault codes. */
export const SCORING_TO_FAULT: Record<string, string[]> = {
  BARRIER: ["barrier_broken"],
  NO_CATCH: ["missed_loop", "illegal_catch"],
  BREAK_BY_HAND: ["string_broken_by_hand"],
  NO_RELEASE: ["rope_did_not_release"],
};

export function faultLabel(code: string): string {
  return FAULTS.find((f) => f.code === code)?.label ?? "Other";
}

export function normalizeFaultCode(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return FAULT_CODES.includes(s) ? s : "other";
}

export function faultTaxonomyPrompt(): string {
  return FAULTS.map((f) => `- ${f.code} (${f.phase}): ${f.label}`).join("\n");
}

/** run_outcome replaces BarrelConnect's barrel_1..3 blocks. */
export const RUN_OUTCOME_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["barrier_broken", "catch_result", "string_release", "swings_observed", "throw_frame", "catch_frame", "estimated_time_seconds"],
  properties: {
    barrier_broken: { anyOf: [{ type: "boolean" }, { type: "null" }] },
    catch_result: { type: "string", enum: ["legal_neck", "illegal", "miss", "not_visible"] },
    string_release: { type: "string", enum: ["clean", "by_hand", "did_not_release", "not_visible"] },
    swings_observed: { anyOf: [{ type: "integer" }, { type: "null" }] },
    throw_frame: { anyOf: [{ type: "integer" }, { type: "null" }] },
    catch_frame: { anyOf: [{ type: "integer" }, { type: "null" }] },
    estimated_time_seconds: { anyOf: [{ type: "number" }, { type: "null" }] },
  },
};

export const CALIBRATED_KEYS = [
  "gap_to_calf_at_barrier_feet",
  "rate_distance_at_throw_feet",
  "throw_distance_feet",
  "loop_diameter_inches",
  "lateral_offset_feet",
  "stop_distance_feet",
  "scale_reference_horse_height_inches",
  "scale_confidence",
] as const;

export const SCALE_MEASUREMENT_LINES = [
  "- gap_to_calf_at_barrier_feet: horse nose to calf as the horse crosses the score line, in FEET.",
  "- rate_distance_at_throw_feet: horse nose to calf hip when the loop leaves the hand, in FEET.",
  "- throw_distance_feet: roper's hand to the calf's head at release, in FEET.",
  "- loop_diameter_inches: loop size at delivery, in INCHES.",
  "- lateral_offset_feet: horse's side-to-side offset from the calf's line of travel at the throw, in FEET.",
  "- stop_distance_feet: horse travel from the catch to a full stop, in FEET.",
  "Only scale when the horse and calf are at a similar distance from the camera (side-on footage). Otherwise return null.",
];

export const ROLE_LINE = "You are an experienced breakaway roping coach";

export const COACHING_RULES = `- run_outcome: barrier_broken, catch_result (legal_neck only when the loop goes over the head and holds around the neck), string_release, swings_observed, throw_frame and catch_frame (1-based image numbers or null), estimated_time_seconds (approximate, null if you cannot see both the start and the string break).
- confidence: "high" only when the start, the throw and the catch are all clearly seen.
- This is coaching only. Never present an official time or a legal/illegal ruling as final; arena officials decide.`;

/** Fractions of the clip to look at in high detail (no start/catch marks): the throw and catch usually sit mid-clip. */
export function isHighDetailFrame(timeMs: number, durationMs: number | null): boolean {
  if (!durationMs || durationMs < 2000) return false;
  const f = Math.min(1, Math.max(0, timeMs / durationMs));
  return f >= 0.25 && f <= 0.85;
}

export function rejectionMessage(verdict: "other_event" | "unclear", detectedLabel: string, reasons: string[]): string {
  const because = reasons.length ? ` Reason: ${reasons.join(", ")}.` : "";
  if (verdict === "other_event") {
    return `This video looks like ${detectedLabel}, not breakaway roping.${because} No breakaway score was given and your credit was returned. Please upload a breakaway run.`;
  }
  return `We couldn't confirm this is a breakaway run.${because} No score was given and your credit was returned. Film side-on from the fence so the box, the calf, the throw and the catch are in view.`;
}
