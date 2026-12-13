// Run: deno test supabase/functions/_shared/
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { evaluateDisciplineCheck } from "./disciplineGate.ts";
import { isOwnedStorageRef } from "./storageScope.ts";
import { GENERIC_ANALYSIS_ERROR, publicErrorMessage } from "./publicError.ts";

const base = {
  what_is_visible: "",
  event_type: "barrel_racing",
  barrels_visible: true,
  barrel_count_visible: 3,
  cloverleaf_pattern_observed: true,
  cattle_visible: false,
  rope_visible: false,
  second_horse_or_hazer_visible: false,
  rider_leaves_horse: false,
  roping_box_or_chute_visible: false,
  supporting_frames: [3, 7, 11],
  gate_confidence: "high",
};

Deno.test("clean barrel run is accepted", () => {
  const r = evaluateDisciplineCheck(base, true);
  assert(r.accepted);
  assertEquals(r.detected_event, "barrel_racing");
  assertEquals(r.message, "");
});

Deno.test("bulldogging labelled correctly is rejected", () => {
  const r = evaluateDisciplineCheck({
    ...base, event_type: "steer_wrestling", barrels_visible: false, cattle_visible: true,
    rider_leaves_horse: true, second_horse_or_hazer_visible: true,
  }, false);
  assert(!r.accepted);
  assertEquals(r.detected_event, "steer_wrestling");
  assertStringIncludes(r.message, "steer wrestling");
});

Deno.test("model says barrel racing but a steer and dismount are visible: rejected as steer wrestling", () => {
  const r = evaluateDisciplineCheck({ ...base, cattle_visible: true, rider_leaves_horse: true }, true);
  assert(!r.accepted);
  assertEquals(r.verdict, "other_event");
  assertEquals(r.detected_event, "steer_wrestling");
});

Deno.test("model says barrel racing but calf and rope visible: rejected as breakaway roping", () => {
  const r = evaluateDisciplineCheck({ ...base, cattle_visible: true, rope_visible: true }, true);
  assert(!r.accepted);
  assertEquals(r.detected_event, "breakaway_roping");
});

Deno.test("breakaway roping labelled correctly is rejected", () => {
  const r = evaluateDisciplineCheck({
    ...base, event_type: "breakaway_roping", barrels_visible: false, cattle_visible: true,
    rope_visible: true, roping_box_or_chute_visible: true,
  }, false);
  assert(!r.accepted);
  assertStringIncludes(r.message, "breakaway roping");
});

Deno.test("team roping inferred from evidence when label is vague", () => {
  const r = evaluateDisciplineCheck({
    ...base, event_type: "other_horse_activity", cattle_visible: true, rope_visible: true,
    second_horse_or_hazer_visible: true,
  }, false);
  assertEquals(r.detected_event, "team_roping");
});

Deno.test("unclear / poor video is rejected without a score", () => {
  const r = evaluateDisciplineCheck({ ...base, event_type: "unclear", barrels_visible: false }, false);
  assert(!r.accepted);
  assertEquals(r.verdict, "unclear");
  assertStringIncludes(r.message, "couldn't confirm");
});

Deno.test("barrel racing label without visible barrels is unclear", () => {
  const r = evaluateDisciplineCheck({ ...base, barrels_visible: false }, true);
  assert(!r.accepted);
  assertEquals(r.verdict, "unclear");
});

Deno.test("contradictory answers are unclear", () => {
  assert(!evaluateDisciplineCheck(base, false).accepted);
});

Deno.test("missing discipline check is rejected", () => {
  assert(!evaluateDisciplineCheck(undefined, true).accepted);
});

Deno.test("pole bending is rejected", () => {
  const r = evaluateDisciplineCheck({ ...base, event_type: "pole_bending", barrels_visible: false }, false);
  assertEquals(r.detected_event, "pole_bending");
  assert(!r.accepted);
});

Deno.test("storage scope: only caller's own prefix in expected bucket", () => {
  const uid = "11111111-2222-3333-4444-555555555555";
  assert(isOwnedStorageRef({ bucket: "video-frames", path: `${uid}/frames/a.jpg` }, "video-frames", uid));
  assert(!isOwnedStorageRef({ bucket: "video-frames", path: `other/frames/a.jpg` }, "video-frames", uid));
  assert(!isOwnedStorageRef({ bucket: "run-videos", path: `${uid}/a.mp4` }, "video-frames", uid));
  assert(!isOwnedStorageRef({ bucket: "video-frames", path: `${uid}/../other/a.jpg` }, "video-frames", uid));
  assert(!isOwnedStorageRef({ bucket: "video-frames", path: `${uid}/%2e%2e/x.jpg` }, "video-frames", uid));
  assert(!isOwnedStorageRef(null, "video-frames", uid));
});

Deno.test("public errors hide upstream details", () => {
  assertEquals(publicErrorMessage(new Error("OpenAI API request failed: 400")), GENERIC_ANALYSIS_ERROR);
  assertEquals(publicErrorMessage(new Error("Unauthorized")), "Unauthorized");
});
