import { CALIBRATED_KEYS, SCALE_MEASUREMENT_LINES } from "./discipline/breakaway.ts";
/**
 * Run-scaling link — turn a walk-around baseline into real inches on a run.
 *
 * The walk-around capture (migration 110) stores one true measurement for a
 * pair: the horse's withers height in inches (`scale_reference_inches`). A run
 * filmed from the rail is otherwise only pixels, so every distance the analyzer
 * reports is an adjective — "tight pocket", "wide rate". Given the horse's real
 * height, the horse itself becomes a ruler in frame: a pocket that spans half a
 * horse-height is roughly 30 inches, and so on.
 *
 * This module is the seam between the two:
 *   - buildScalePrompt() produces the extra instructions injected into the
 *     analyze-video prompt when an active baseline with a real height exists.
 *   - extractCalibratedMeasurements() pulls the structured inch/foot block back
 *     out of the model's response text.
 *
 * CALIBRATED_MEASUREMENTS_SCHEMA is the JSON-Schema fragment for that block, so
 * analyze-video can splice it into its strict structured-output schema and the
 * model is actually required to return it. Keeping the shape here keeps the
 * prompt, the schema, and the extractor from drifting apart.
 */

/** Fields the model returns when a run is scaled against a baseline. */
export const CALIBRATED_MEASUREMENT_KEYS = CALIBRATED_KEYS;

/**
 * JSON-Schema fragment for the calibrated block. A nullable number for every
 * distance (the model must return null, not omit, when a barrel is not clearly
 * visible), plus the reference height it worked from and its own confidence.
 * Written for OpenAI strict structured outputs: `additionalProperties: false`
 * and every property required.
 */
export const CALIBRATED_MEASUREMENTS_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: [...CALIBRATED_MEASUREMENT_KEYS],
  properties: {
    gap_to_calf_at_barrier_feet: { anyOf: [{ type: "number" }, { type: "null" }] },
    rate_distance_at_throw_feet: { anyOf: [{ type: "number" }, { type: "null" }] },
    throw_distance_feet: { anyOf: [{ type: "number" }, { type: "null" }] },
    loop_diameter_inches: { anyOf: [{ type: "number" }, { type: "null" }] },
    lateral_offset_feet: { anyOf: [{ type: "number" }, { type: "null" }] },
    stop_distance_feet: { anyOf: [{ type: "number" }, { type: "null" }] },
    scale_reference_horse_height_inches: { anyOf: [{ type: "number" }, { type: "null" }] },
    scale_confidence: { type: "string", enum: ["high", "medium", "low"] },
  },
};

type ScaleBaseline = {
  scale_reference_inches: number;
  // The full baseline `measurements` JSONB. Optional supporting proportions.
  measurements?: Record<string, unknown> | null;
};

/** Round to one decimal for prompt readability; guards against NaN/Infinity. */
function oneDecimal(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return (Math.round(n * 10) / 10).toString();
}

/**
 * Extra instructions appended to the analyze-video prompt when the pair has a
 * baseline with a confirmed height. Tells the model to use the horse as a
 * real-world ruler and to fill in the calibrated_measurements block.
 *
 * This is ADDITIVE — the caller appends it to the existing coaching prompt; it
 * never replaces the qualitative analysis instructions.
 */
export function buildScalePrompt(baseline: ScaleBaseline): string {
  const heightInches = baseline.scale_reference_inches;
  const heightHands = heightInches / 4;

  // A couple of derived reference spans make the "ruler" concrete for the model.
  const halfHeight = heightInches / 2;
  const bodyLengthApprox = heightInches * 1.1; // horses run ~1:1 to 1.2:1 length:height

  const lines = [
    "",
    "=== REAL-WORLD SCALE CALIBRATION ===",
    `This exact horse has been pre-measured from a standing walk-around baseline. Its height at the withers is ${oneDecimal(
      heightInches,
    )} inches (${oneDecimal(heightHands)} hands). This is a TRUE, real-world measurement — not an estimate.`,
    "",
    "Use the horse's body as a physical ruler to convert what you see in the frames into REAL distances:",
    `- Withers height (ground to top of shoulder): ~${oneDecimal(heightInches)} in.`,
    `- Roughly half the withers height: ~${oneDecimal(halfHeight)} in.`,
    `- Approximate body length (point of shoulder to point of buttock): ~${oneDecimal(
      bodyLengthApprox,
    )} in.`,
    "Compare on-screen distances to these known spans of the SAME horse in the SAME frame to keep perspective honest (a horse close to the camera looks larger — always scale against the horse in that frame, not another).",
    "",
    "Estimate and report these REAL measurements in the calibrated_measurements object:",
    ...SCALE_MEASUREMENT_LINES,
    `- scale_reference_horse_height_inches: echo back the reference height you used (${oneDecimal(
      heightInches,
    )}).`,
    '- scale_confidence: "high" if the horse is fully visible and well-framed at the throw and catch, "medium" if partially occluded or the angle is oblique, "low" if the horse is often cut off or far away.',
    "",
    "Rules:",
    "- Return a number ONLY if you can actually see that moment well enough to scale it; otherwise null (do NOT guess or fabricate a number).",
    "- Never invent precision you do not have — round to the nearest inch/foot.",
    "- If nothing can be scaled, set scale_confidence to \"low\" and all distance fields to null.",
    "- These calibrated numbers are IN ADDITION TO the qualitative analysis, which you must still complete in full.",
    "=== END SCALE CALIBRATION ===",
    "",
  ];

  return lines.join("\n");
}

/** True when `v` is a plain object we can treat as a record. */
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Does this object look like a calibrated-measurements block? */
function looksCalibrated(obj: Record<string, unknown>): boolean {
  return (
    "scale_reference_horse_height_inches" in obj ||
    "scale_confidence" in obj ||
    "rate_distance_at_throw_feet" in obj ||
    "throw_distance_feet" in obj
  );
}

/** First balanced `{ ... }` at or after `from` (ignores braces inside strings). */
function firstBalancedObject(text: string, from = 0): string | null {
  const start = text.indexOf("{", from);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (c === "\\" && inString) {
      escape = true;
      continue;
    }
    if (c === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** Keep only the calibrated fields; coerce numeric strings to numbers. */
function normalizeCalibrated(
  obj: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of CALIBRATED_MEASUREMENT_KEYS) {
    if (!(key in obj)) continue;
    const raw = obj[key];
    if (key === "scale_confidence") {
      out[key] = typeof raw === "string" ? raw.toLowerCase() : raw;
      continue;
    }
    if (raw === null || raw === undefined) {
      out[key] = null;
    } else if (typeof raw === "number") {
      out[key] = Number.isFinite(raw) ? raw : null;
    } else if (typeof raw === "string" && raw.trim() !== "" && !Number.isNaN(Number(raw))) {
      out[key] = Number(raw);
    } else {
      out[key] = null;
    }
  }
  return out;
}

/**
 * Pull the calibrated block out of the model's response text.
 *
 * Handles, in order:
 *   1. The whole response is JSON containing a `calibrated_measurements` key
 *      (the strict structured-output path used by analyze-video).
 *   2. A ```json ... ``` (or bare ``` ... ```) fenced block.
 *   3. Any balanced `{ ... }` object that looks like a calibrated block.
 *
 * Returns a normalized record of just the calibrated fields, or null when
 * nothing usable is present or parseable.
 */
export function extractCalibratedMeasurements(
  responseText: string,
): Record<string, unknown> | null {
  if (!responseText || typeof responseText !== "string") return null;
  const text = responseText.trim();
  if (!text) return null;

  // 1. Whole-response JSON with a calibrated_measurements field.
  try {
    const parsed = JSON.parse(text) as unknown;
    if (isRecord(parsed)) {
      const nested = parsed["calibrated_measurements"];
      if (isRecord(nested) && looksCalibrated(nested)) {
        return normalizeCalibrated(nested);
      }
      if (looksCalibrated(parsed)) {
        return normalizeCalibrated(parsed);
      }
    }
  } catch {
    // Not pure JSON — fall through to block extraction.
  }

  // 2. Fenced code block(s).
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(text)) !== null) {
    const inner = m[1]?.trim();
    if (!inner) continue;
    try {
      const parsed = JSON.parse(inner) as unknown;
      if (isRecord(parsed)) {
        const nested = parsed["calibrated_measurements"];
        if (isRecord(nested) && looksCalibrated(nested)) {
          return normalizeCalibrated(nested);
        }
        if (looksCalibrated(parsed)) {
          return normalizeCalibrated(parsed);
        }
      }
    } catch {
      // try next fence
    }
  }

  // 3. Scan for any balanced object that looks calibrated.
  let searchFrom = 0;
  for (let guard = 0; guard < 200; guard++) {
    const candidate = firstBalancedObject(text, searchFrom);
    if (!candidate) break;
    const at = text.indexOf(candidate, searchFrom);
    searchFrom = at + 1;
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (isRecord(parsed)) {
        const nested = parsed["calibrated_measurements"];
        if (isRecord(nested) && looksCalibrated(nested)) {
          return normalizeCalibrated(nested);
        }
        if (looksCalibrated(parsed)) {
          return normalizeCalibrated(parsed);
        }
      }
    } catch {
      // not valid JSON, keep scanning
    }
  }

  return null;
}


/** Shown with every walk-around baseline result (stored and returned by analyze-baseline). */
export const BASELINE_DISCLAIMER =
  "This is a coaching reference only. It is not a veterinary or soundness judgment.";

function fmtTilt(v: unknown): string | null {
  const n = typeof v === "number" ? v : Number(v);
  if (v == null || !Number.isFinite(n)) return null;
  return `${n > 0 ? "+" : ""}${Math.round(n * 10) / 10}°`;
}

/**
 * Extra analyze-video instructions from the baseline's `resting_asymmetry`
 * block, so a rider's normal at-rest tilt is not flagged as a fault every run.
 * Returns "" when the baseline has no usable asymmetry data.
 */
export function buildRestingAsymmetryPrompt(measurements: Record<string, unknown> | null | undefined): string {
  if (!isRecord(measurements)) return "";
  const ra = measurements.resting_asymmetry;
  if (!isRecord(ra)) return "";
  const conf = typeof ra.confidence === "number" ? ra.confidence : Number(ra.confidence);
  if (Number.isFinite(conf) && conf < 0.3) return "";

  const facts: string[] = [];
  const shoulder = fmtTilt(ra.rider_shoulder_tilt_deg);
  const hip = fmtTilt(ra.rider_hip_tilt_deg);
  const head = typeof ra.rider_head_offset_ratio === "number" ? ra.rider_head_offset_ratio : null;
  if (shoulder) facts.push(`rider shoulder tilt at rest ${shoulder}`);
  if (hip) facts.push(`rider hip tilt at rest ${hip}`);
  if (head != null && Number.isFinite(head)) facts.push(`rider head offset at rest ${Math.round(head * 100) / 100}`);
  if (ra.horse_stance_even === false) facts.push("the horse did not stand square at rest");
  const notes = typeof ra.notes === "string" ? ra.notes.trim().slice(0, 300) : "";
  if (facts.length === 0 && !notes) return "";

  return [
    "",
    "=== RESTING ASYMMETRY (from this pair's walk-around baseline) ===",
    `At rest: ${facts.length ? facts.join("; ") : "see notes"}.${notes ? ` Notes: ${notes}` : ""}`,
    "Treat these as this pair's normal anatomy. Do NOT report them as faults. Only flag rider position or lean when it is clearly worse than this resting baseline, and say that it is beyond their normal.",
    "=== END RESTING ASYMMETRY ===",
    "",
  ].join("\n");
}
