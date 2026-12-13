/**
 * Discipline gate shared by the run-analysis edge functions.
 *
 * Why this exists: a coach submitted a steer wrestling (bulldogging) video and a
 * breakaway roping video to the barrel racing analysis and got a "no issues"
 * result for both. The old prompt asked the model one yes/no question
 * ("is this barrel racing?") with no evidence, and the app never read the
 * answer. This module makes the model write down what it actually SEES first
 * (barrels, cattle, ropes, a rider leaving the horse...), then applies fixed
 * server-side rules to that evidence. The model cannot talk its way past a
 * steer in the frame.
 */

export const DETECTED_EVENTS = [
  "barrel_racing",
  "pole_bending",
  "breakaway_roping",
  "tie_down_roping",
  "team_roping",
  "steer_wrestling",
  "goat_tying",
  "bull_riding",
  "saddle_bronc",
  "bareback_bronc",
  "other_horse_activity",
  "not_rodeo",
  "unclear",
] as const;

export type DetectedEvent = (typeof DETECTED_EVENTS)[number];

export const EVENT_LABELS: Record<DetectedEvent, string> = {
  barrel_racing: "barrel racing",
  pole_bending: "pole bending",
  breakaway_roping: "breakaway roping",
  tie_down_roping: "tie-down roping",
  team_roping: "team roping",
  steer_wrestling: "steer wrestling (bulldogging)",
  goat_tying: "goat tying",
  bull_riding: "bull riding",
  saddle_bronc: "saddle bronc riding",
  bareback_bronc: "bareback bronc riding",
  other_horse_activity: "a horse activity other than barrel racing",
  not_rodeo: "something other than a rodeo event",
  unclear: "unclear",
};

/** Must be the FIRST property of the output schema so it is generated before any score. */
export const DISCIPLINE_CHECK_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: [
    "what_is_visible",
    "event_type",
    "barrels_visible",
    "barrel_count_visible",
    "cloverleaf_pattern_observed",
    "cattle_visible",
    "rope_visible",
    "second_horse_or_hazer_visible",
    "second_roper_visible",
    "rider_leaves_horse",
    "roping_box_or_chute_visible",
    "supporting_frames",
    "gate_confidence",
  ],
  properties: {
    what_is_visible: { type: "string" },
    event_type: { type: "string", enum: [...DETECTED_EVENTS] },
    barrels_visible: { type: "boolean" },
    barrel_count_visible: { type: "integer" },
    cloverleaf_pattern_observed: { type: "boolean" },
    cattle_visible: { type: "boolean" },
    rope_visible: { type: "boolean" },
    second_horse_or_hazer_visible: { type: "boolean" },
    second_roper_visible: { type: "boolean" },
    rider_leaves_horse: { type: "boolean" },
    roping_box_or_chute_visible: { type: "boolean" },
    supporting_frames: { type: "array", items: { type: "integer" } },
    gate_confidence: { type: "string", enum: ["high", "medium", "low"] },
  },
};

/** Prompt block that teaches the model how to tell the events apart. */
export const DISCIPLINE_CHECK_PROMPT = `STEP 1 — DISCIPLINE CHECK (fill "discipline_check" FIRST, before any coaching or scores).
Describe in "what_is_visible" exactly what you see across the frames (animals, people, equipment, arena layout, what the rider does). Then answer each evidence field from what is VISIBLE, not from what the user expects.

How the events differ:
- BARREL RACING: ONE horse and rider, NO cattle, NO rope. Three large barrels (usually metal or plastic drums) set in a triangle; the horse circles each barrel tightly (cloverleaf pattern) and the rider stays in the saddle the whole time, then runs home.
- POLE BENDING: one horse and rider weaving through a straight line of six tall poles. No barrels.
- BREAKAWAY ROPING: a rider on horseback ropes a CALF; the rope is tied to the saddle horn with a string/flag and "breaks away". Calf + rope visible; rider usually stays mounted.
- TIE-DOWN ROPING: rider ropes a calf, DISMOUNTS, runs to the calf and ties its legs.
- TEAM ROPING: TWO riders (header and heeler) rope one STEER together.
- STEER WRESTLING / BULLDOGGING: a rider on a fast horse chases a STEER beside a second rider (the hazer), slides off the horse onto the steer's horns and wrestles it to the ground.
- GOAT TYING: rider dismounts and ties a staked goat.
- BULL RIDING / SADDLE BRONC / BAREBACK BRONC: rider tries to stay on a bucking animal coming out of a chute.

Rules:
- second_roper_visible: true only when a SECOND rider is also roping the same animal (team roping). A mounted flagger, barrier man or pickup rider is NOT a second roper.
- If the rider dismounts and runs to the calf, it is tie-down roping, not breakaway.
- If you cannot see the calf, the throw or the run itself (too dark, too far, cropped, mostly blurred), set event_type "unclear".
- The user has submitted this for analysis in a specific event. That is NOT evidence. Judge only the frames.
- supporting_frames: 1-based image numbers that best show your evidence.`;

export type DisciplineCheck = {
  what_is_visible?: string;
  event_type?: string;
  barrels_visible?: boolean;
  barrel_count_visible?: number;
  cloverleaf_pattern_observed?: boolean;
  cattle_visible?: boolean;
  rope_visible?: boolean;
  second_horse_or_hazer_visible?: boolean;
  second_roper_visible?: boolean;
  rider_leaves_horse?: boolean;
  roping_box_or_chute_visible?: boolean;
  supporting_frames?: number[];
  gate_confidence?: string;
};

export type GateVerdict = "barrel_racing" | "other_event" | "unclear";

export type GateResult = {
  accepted: boolean;
  verdict: GateVerdict;
  detected_event: DetectedEvent;
  reasons: string[];
  /** Plain-language message to show the rider when not accepted ("" when accepted). */
  message: string;
};

function asEvent(value: unknown): DetectedEvent {
  return (DETECTED_EVENTS as readonly string[]).includes(String(value))
    ? (value as DetectedEvent)
    : "unclear";
}

/** Best guess at the real event from evidence alone, for when the model's label contradicts it. */
function inferEventFromEvidence(c: DisciplineCheck): DetectedEvent {
  if (c.cattle_visible && c.rider_leaves_horse && !c.rope_visible) return "steer_wrestling";
  if (c.cattle_visible && c.rope_visible && c.rider_leaves_horse) return "tie_down_roping";
  if (c.cattle_visible && c.rope_visible && c.second_horse_or_hazer_visible) return "team_roping";
  if (c.cattle_visible && c.rope_visible) return "breakaway_roping";
  return "unclear";
}

/**
 * Deterministic decision on top of the model's evidence. A run is accepted as
 * barrel racing ONLY when the model says barrel racing, barrels are visible,
 * and none of the hard disqualifiers (cattle, rope, rider leaving the horse)
 * are present. Anything else is rejected as another event or as unclear.
 */
export function evaluateDisciplineCheck(
  raw: unknown,
  modelSaysBarrelRacing?: unknown,
): GateResult {
  const c = (raw && typeof raw === "object" ? raw : {}) as DisciplineCheck;
  const labelled = asEvent(c.event_type);
  const reasons: string[] = [];

  if (c.cattle_visible) reasons.push("there is a calf or steer in the frames");
  if (c.rope_visible) reasons.push("a rope is being used");
  if (c.rider_leaves_horse) reasons.push("the rider leaves the horse during the run");
  const disqualified = reasons.length > 0;

  let verdict: GateVerdict;
  let detected: DetectedEvent = labelled;

  if (!raw || typeof raw !== "object") {
    verdict = "unclear";
    detected = "unclear";
    reasons.push("the AI did not return its discipline check");
  } else if (labelled === "barrel_racing") {
    if (disqualified) {
      verdict = "other_event";
      detected = inferEventFromEvidence(c);
      if (detected === "unclear") verdict = "unclear";
    } else if (!c.barrels_visible) {
      verdict = "unclear";
      detected = "unclear";
      reasons.push("no barrels are visible in the frames");
    } else if (modelSaysBarrelRacing === false) {
      verdict = "unclear";
      detected = "unclear";
      reasons.push("the AI's answers contradicted each other");
    } else {
      verdict = "barrel_racing";
    }
  } else if (labelled === "unclear" || labelled === "not_rodeo" || labelled === "other_horse_activity") {
    // Vague label: let hard evidence name the event when it can.
    const inferred = disqualified ? inferEventFromEvidence(c) : "unclear";
    if (inferred !== "unclear") {
      verdict = "other_event";
      detected = inferred;
    } else if (labelled === "unclear") {
      verdict = "unclear";
      reasons.push("the frames do not clearly show a barrel racing run");
    } else {
      verdict = "other_event";
    }
  } else {
    // The model named a specific non-barrel event.
    verdict = "other_event";
  }

  return {
    accepted: verdict === "barrel_racing",
    verdict,
    detected_event: detected,
    reasons,
    message: verdict === "barrel_racing" ? "" : buildRejectionMessage(verdict, detected, reasons),
  };
}

export function buildRejectionMessage(
  verdict: GateVerdict,
  detected: DetectedEvent,
  reasons: string[],
): string {
  const because = reasons.length > 0 ? ` Reason: ${joinReasons(reasons)}.` : "";
  if (verdict === "other_event" && detected !== "unclear") {
    return `This video looks like ${EVENT_LABELS[detected]}, not barrel racing.${because} ` +
      "No barrel racing score was given. Please upload a barrel racing run.";
  }
  return `We couldn't confirm this is a barrel racing run.${because} ` +
    "No score was given. Please upload a barrel racing run filmed so the barrels and the whole pattern are in view.";
}

function joinReasons(reasons: string[]): string {
  if (reasons.length === 1) return reasons[0];
  return `${reasons.slice(0, -1).join(", ")} and ${reasons[reasons.length - 1]}`;
}

/** What we tell the rider when the AI found nothing concrete to fix. Never "no issues". */
export const NO_VISIBLE_FAULT_NOTE =
  "The AI could not clearly see a specific fault in these frames. That does not mean the run was " +
  "flawless: still frames can miss contact and timing. For a more useful review, film side-on " +
  "from the fence with the whole pattern in view.";


/**
 * Discipline-configurable gate (Rodeoapps.pro shared engine). Each app passes
 * its own evidence rule; the model's label alone can never get a run scored.
 */
export function evaluateDisciplineCheckFor(
  raw: unknown,
  rule: (c: DisciplineCheck, labelled: DetectedEvent) => { verdict: "accepted" | "other_event" | "unclear"; detected: DetectedEvent; reasons: string[] },
  message: (verdict: "other_event" | "unclear", detectedLabel: string, reasons: string[]) => string,
): GateResult & { acceptedForDiscipline: boolean } {
  if (!raw || typeof raw !== "object") {
    const reasons = ["the AI did not return its discipline check"];
    return { accepted: false, acceptedForDiscipline: false, verdict: "unclear", detected_event: "unclear", reasons, message: message("unclear", EVENT_LABELS.unclear, reasons) };
  }
  const c = raw as DisciplineCheck;
  const labelled = asEvent(c.event_type);
  const out = rule(c, labelled);
  const accepted = out.verdict === "accepted";
  return {
    accepted,
    acceptedForDiscipline: accepted,
    verdict: (accepted ? "barrel_racing" : out.verdict) as GateVerdict,
    detected_event: out.detected,
    reasons: out.reasons,
    message: accepted ? "" : message(out.verdict as "other_event" | "unclear", EVENT_LABELS[out.detected] ?? "another event", out.reasons),
  };
}
