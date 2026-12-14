/**
 * Breakaway AI Analysis labels for the app. Mirrors
 * supabase/functions/_shared/discipline/breakaway.ts (keep in sync).
 */
export const BREAKAWAY_PHASES: { key: string; label: string }[] = [
  { key: 'box_and_start', label: 'Box & start' },
  { key: 'barrier_and_score', label: 'Barrier & score' },
  { key: 'rate_and_position', label: 'Rate & position' },
  { key: 'swing_and_delivery', label: 'Swing & delivery' },
  { key: 'catch_and_string_break', label: 'Catch & string break' },
  { key: 'horse_stop', label: 'Horse stop' },
  { key: 'rider_position', label: 'Rider position' },
];

export const BREAKAWAY_FAULTS: { code: string; phase: string; label: string }[] = [
  { code: 'barrier_broken', phase: 'start', label: 'Broke the barrier' },
  { code: 'late_start', phase: 'start', label: 'Late out of the box' },
  { code: 'horse_anticipates_box', phase: 'start', label: 'Horse anticipates / won\'t stand in the box' },
  { code: 'overran_calf', phase: 'position', label: 'Overran the calf' },
  { code: 'too_far_back', phase: 'position', label: 'Too far back when throwing' },
  { code: 'wrong_side_or_angle', phase: 'position', label: 'Wrong side or angle on the calf' },
  { code: 'horse_ducked_off', phase: 'position', label: 'Horse ducked off' },
  { code: 'late_or_slow_swing', phase: 'delivery', label: 'Late or slow swing' },
  { code: 'loop_too_small', phase: 'delivery', label: 'Loop too small' },
  { code: 'loop_too_big', phase: 'delivery', label: 'Loop too big' },
  { code: 'flat_or_closed_loop', phase: 'delivery', label: 'Flat or closed loop' },
  { code: 'reaching_throw', phase: 'delivery', label: 'Reached / threw too far' },
  { code: 'missed_loop', phase: 'catch', label: 'Missed loop' },
  { code: 'illegal_catch', phase: 'catch', label: 'Illegal catch (leg, belly, flank, tail)' },
  { code: 'string_broken_by_hand', phase: 'catch', label: 'String broken by hand' },
  { code: 'rope_did_not_release', phase: 'catch', label: 'Rope did not break away from the horn' },
  { code: 'rope_dragged_or_early_slack', phase: 'catch', label: 'Dragged rope / slack too early' },
  { code: 'weak_or_late_stop', phase: 'stop', label: 'Weak or late stop' },
  { code: 'horse_stopped_before_catch', phase: 'stop', label: 'Horse stopped before the catch' },
  { code: 'rider_off_balance', phase: 'rider', label: 'Rider off balance' },
  { code: 'rider_stands_or_leans_early', phase: 'rider', label: 'Rider stands or leans early' },
  { code: 'other', phase: 'other', label: 'Other' },
];

const FAULT_LABEL = new Map(BREAKAWAY_FAULTS.map((f) => [f.code, f.label]));
export const faultLabel = (code: string): string => FAULT_LABEL.get(code) ?? code.replace(/_/g, ' ');
