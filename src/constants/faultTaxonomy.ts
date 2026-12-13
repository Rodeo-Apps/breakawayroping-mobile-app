/**
 * The closed list of barrel-run faults.
 *
 * This is the group-by key for every rollup in the app: a rider's trend, a
 * team's prevalence matrix, the eval set. If the model is free to invent a
 * label per video then "dropped shoulder", "shoulder drop" and "posture"
 * become three separate problems affecting one rider each, instead of one
 * problem affecting three riders — which is the number a coach is here for.
 *
 * Mirrors `public.fault_categories` (migration 099). Change both together and
 * bump FAULT_TAXONOMY_VERSION; analyses are stamped with the version they were
 * produced under so last season's reports keep their meaning.
 */

export const FAULT_TAXONOMY_VERSION = 1;

export type FaultPhase = "approach" | "turn" | "rider" | "exit" | "other";
export type FaultSeverity = "low" | "medium" | "high";

export type FaultCategory = {
  code: string;
  phase: FaultPhase;
  label: string;
  description: string;
  /** Short instruction a coach would actually say. Null for the catch-all. */
  coachPrompt: string | null;
};

export const FAULT_CATEGORIES: readonly FaultCategory[] = [
  // ---- Approach ----
  {
    code: "approach_wide",
    phase: "approach",
    label: "Wide approach",
    description:
      "Comes into the barrel with too much room, costing ground on the way in.",
    coachPrompt: "Shorten the approach line; ride to the pocket, not around it.",
  },
  {
    code: "approach_tight",
    phase: "approach",
    label: "Approach too tight",
    description:
      "Runs in too close to leave a workable pocket, forcing a cramped turn.",
    coachPrompt: "Widen the entry a stride out so the horse has somewhere to turn.",
  },
  {
    code: "approach_late_rate",
    phase: "approach",
    label: "Late rate",
    description:
      "No gather before the turn; the horse is still flat when it reaches the barrel.",
    coachPrompt: "Ask for the rate a full stride earlier and hold it.",
  },
  {
    code: "approach_over_check",
    phase: "approach",
    label: "Over-checking",
    description:
      "Pulls too hard on the approach and kills forward motion into the turn.",
    coachPrompt: "Trade the pull for a seat cue; carry speed into the pocket.",
  },

  // ---- Turn ----
  {
    code: "pocket_small",
    phase: "turn",
    label: "Pocket collapsed",
    description:
      "The pocket closes at the barrel, so the horse has to shoulder around it.",
    coachPrompt: "Pocket drills at a trot until the shape holds at speed.",
  },
  {
    code: "pocket_large",
    phase: "turn",
    label: "Pocket too big",
    description: "Drifts away from the barrel through the turn, adding distance.",
    coachPrompt: "Ride a smaller circle around a single barrel to rebuild the shape.",
  },
  {
    code: "shoulder_drop",
    phase: "turn",
    label: "Inside shoulder dropping",
    description: "The horse leans in through the turn instead of staying upright.",
    coachPrompt: "Counter-arc work; lift the inside shoulder before the turn starts.",
  },
  {
    code: "hip_out",
    phase: "turn",
    label: "Losing the hip",
    description:
      "Haunches swing out through the turn, so the hind end never gets under.",
    coachPrompt: "Two-track and haunches-in work off the pattern.",
  },
  {
    code: "turn_finished_wide",
    phase: "turn",
    label: "Turn finished wide",
    description:
      "The back half of the turn opens up and the horse leaves off-line.",
    coachPrompt: "Finish the turn before asking to run; complete the shape.",
  },

  // ---- Rider ----
  {
    code: "rider_leaning_in",
    phase: "rider",
    label: "Rider leaning in",
    description:
      "Rider tips into the turn ahead of the horse and unweights the outside stirrup.",
    coachPrompt: "Stay tall and centred; let the horse turn underneath you.",
  },
  {
    code: "rider_late_eyes",
    phase: "rider",
    label: "Eyes late to the next barrel",
    description:
      "Head and eyes stay on the barrel being turned instead of the next one.",
    coachPrompt: "Find the next barrel as the turn reaches its apex.",
  },
  {
    code: "rider_hands_high",
    phase: "rider",
    label: "Hands high",
    description:
      "Hands lift and pull rather than guiding, raising the horse's head.",
    coachPrompt: "Hands down and forward; guide with the outside rein.",
  },
  {
    code: "rider_out_of_seat",
    phase: "rider",
    label: "Out of the seat",
    description:
      "Rider comes off the seat through the turn and loses the driving aid.",
    coachPrompt: "Sit the turn; stand only on the straightaways.",
  },
  {
    code: "rider_uneven_weight",
    phase: "rider",
    label: "Uneven weight",
    description:
      "Weight is unbalanced between the stirrups, tilting the horse through the turn.",
    coachPrompt: "Even-stirrup drills at a lope, both directions.",
  },

  // ---- Exit ----
  {
    code: "exit_slow_first_stride",
    phase: "exit",
    label: "Slow first stride out",
    description: "The horse walks out of the turn before finding a run.",
    coachPrompt: "Ask for the run at the apex, not after the turn is finished.",
  },
  {
    code: "exit_off_line",
    phase: "exit",
    label: "Leaves off-line",
    description: "Exits the barrel pointed somewhere other than the next one.",
    coachPrompt: "Ride the exit line; finish the turn facing where you are going.",
  },
  {
    code: "barrel_contact",
    phase: "exit",
    label: "Barrel contact",
    description: "The barrel is touched or tipped.",
    coachPrompt: "Back off the pocket a hand-width until the contact stops.",
  },
  {
    code: "wrong_lead",
    phase: "exit",
    label: "Wrong or late lead",
    description:
      "Leaves on the wrong lead or changes late on the way to the next barrel.",
    coachPrompt: "Simple lead changes on a straight line before adding the pattern.",
  },
  {
    code: "home_run_slow",
    phase: "exit",
    label: "Slow run home",
    description: "Does not drive home after the third barrel.",
    coachPrompt: "Finish past the timer line every run, practice included.",
  },

  // ---- Fallback ----
  {
    code: "other",
    phase: "other",
    label: "Other",
    description:
      "Something outside the taxonomy. Use only when nothing else fits, and say what it is.",
    coachPrompt: null,
  },
] as const;

/** Every valid code, in the order the model should see them. */
export const FAULT_CODES: readonly string[] = FAULT_CATEGORIES.map((f) => f.code);

export const FAULT_CATEGORY_BY_CODE: Readonly<Record<string, FaultCategory>> =
  FAULT_CATEGORIES.reduce<Record<string, FaultCategory>>((acc, f) => {
    acc[f.code] = f;
    return acc;
  }, {});

export const CATCH_ALL_FAULT_CODE = "other";

/** Human label for a code, falling back to the raw code for legacy rows. */
export function faultLabel(code: string | null | undefined): string {
  if (!code) return "Unknown";
  return FAULT_CATEGORY_BY_CODE[code]?.label ?? code;
}

export function faultPhase(code: string | null | undefined): FaultPhase {
  if (!code) return "other";
  return FAULT_CATEGORY_BY_CODE[code]?.phase ?? "other";
}

/**
 * Coerce whatever came back (including analyses written before the taxonomy
 * existed) into a known code, so old and new rows can be counted together.
 */
export function normalizeFaultCode(raw: string | null | undefined): string {
  if (!raw) return CATCH_ALL_FAULT_CODE;
  const trimmed = raw.trim().toLowerCase();
  if (FAULT_CATEGORY_BY_CODE[trimmed]) return trimmed;

  const collapsed = trimmed.replace(/[\s-]+/g, "_");
  if (FAULT_CATEGORY_BY_CODE[collapsed]) return collapsed;

  // Legacy free-text categories from before migration 099.
  const legacy: Record<string, string> = {
    approach: "approach_wide",
    pocket: "pocket_small",
    posture: "rider_leaning_in",
    rate: "approach_late_rate",
    turn: "turn_finished_wide",
    shoulder: "shoulder_drop",
    hip: "hip_out",
    hands: "rider_hands_high",
    eyes: "rider_late_eyes",
    exit: "exit_off_line",
    lead: "wrong_lead",
  };
  return legacy[collapsed] ?? CATCH_ALL_FAULT_CODE;
}
