import { assertEquals } from "jsr:@std/assert@1";
import { evaluateDisciplineCheckFor } from "../disciplineGate.ts";
import { decideOutputScope, decidePackPurchase } from "../entitlement.ts";
import { evaluateBreakawayEvidence, FAULT_CODES, normalizeFaultCode, PHASES, rejectionMessage } from "./breakaway.ts";

const base = {
  what_is_visible: "",
  barrels_visible: false,
  barrel_count_visible: 0,
  cloverleaf_pattern_observed: false,
  cattle_visible: true,
  rope_visible: true,
  second_horse_or_hazer_visible: false,
  second_roper_visible: false,
  rider_leaves_horse: false,
  roping_box_or_chute_visible: true,
  supporting_frames: [1],
  gate_confidence: "high",
};
const gate = (c: Record<string, unknown>) => evaluateDisciplineCheckFor(c, evaluateBreakawayEvidence, rejectionMessage);

Deno.test("accepts a mounted single roper on a calf", () => {
  const g = gate({ ...base, event_type: "breakaway_roping" });
  assertEquals(g.accepted, true);
  assertEquals(g.detected_event, "breakaway_roping");
});
Deno.test("rejects tie-down (rider leaves horse)", () => {
  const g = gate({ ...base, event_type: "breakaway_roping", rider_leaves_horse: true });
  assertEquals(g.accepted, false);
  assertEquals(g.detected_event, "tie_down_roping");
});
Deno.test("rejects team roping (second roper)", () => {
  const g = gate({ ...base, event_type: "team_roping", second_roper_visible: true });
  assertEquals(g.detected_event, "team_roping");
});
Deno.test("rejects barrel racing", () => {
  const g = gate({ ...base, event_type: "barrel_racing", cattle_visible: false, rope_visible: false, barrels_visible: true });
  assertEquals(g.accepted, false);
  assertEquals(g.detected_event, "barrel_racing");
});
Deno.test("mounted flagger alone is not a disqualifier", () => {
  const g = gate({ ...base, event_type: "breakaway_roping", second_horse_or_hazer_visible: true });
  assertEquals(g.accepted, true);
});
Deno.test("no throw visible is unclear", () => {
  const g = gate({ ...base, event_type: "breakaway_roping", rope_visible: false });
  assertEquals(g.accepted, false);
  assertEquals(g.detected_event, "unclear");
});
Deno.test("missing discipline check is unclear", () => {
  assertEquals(gate(null as unknown as Record<string, unknown>).accepted, false);
});
Deno.test("seven phases and coded faults", () => {
  assertEquals(PHASES.length, 7);
  assertEquals(FAULT_CODES.includes("barrier_broken"), true);
  assertEquals(normalizeFaultCode("Barrier Broken"), "barrier_broken");
  assertEquals(normalizeFaultCode("made up"), "other");
});
Deno.test("packs are premium-only", () => {
  assertEquals(decidePackPurchase("none").allowed, false);
  assertEquals(decidePackPurchase("premium").allowed, true);
});
Deno.test("scaling is premium + full only when enforced", () => {
  assertEquals(decideOutputScope("none", "quick", true).scaling, false);
  assertEquals(decideOutputScope("premium", "full", true).scaling, true);
});
