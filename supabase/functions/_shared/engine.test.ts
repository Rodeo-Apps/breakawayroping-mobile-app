import { assertEquals } from "jsr:@std/assert@1";
import { clipRequired, engineConfigFromEnv, planEngineRun, selectEngine } from "./engine.ts";

Deno.test("selectEngine: defaults to frames for empty/unknown values", () => {
  assertEquals(selectEngine(undefined), "frames");
  assertEquals(selectEngine(""), "frames");
  assertEquals(selectEngine("gemeni"), "frames");
  assertEquals(selectEngine(" Gemini "), "gemini");
  assertEquals(selectEngine("BOTH"), "both");
});

Deno.test("planEngineRun: frames never calls Gemini", () => {
  assertEquals(planEngineRun("frames", { hasGeminiKey: true, hasClip: true }), {
    primary: "frames", runFrames: true, runGemini: false, fallbackReason: null,
  });
});

Deno.test("planEngineRun: gemini without key or clip falls back to frames", () => {
  const noKey = planEngineRun("gemini", { hasGeminiKey: false, hasClip: true });
  assertEquals([noKey.primary, noKey.runGemini, noKey.fallbackReason], ["frames", false, "GEMINI_API_KEY not set"]);
  const noClip = planEngineRun("both", { hasGeminiKey: true, hasClip: false });
  assertEquals([noClip.primary, noClip.runGemini, noClip.fallbackReason], ["frames", false, "no clip uploaded"]);
});

Deno.test("planEngineRun: gemini primary, both shows frames", () => {
  assertEquals(planEngineRun("gemini", { hasGeminiKey: true, hasClip: true }), {
    primary: "gemini", runFrames: false, runGemini: true, fallbackReason: null,
  });
  assertEquals(planEngineRun("both", { hasGeminiKey: true, hasClip: true }), {
    primary: "frames", runFrames: true, runGemini: true, fallbackReason: null,
  });
});

Deno.test("clipRequired + engineConfigFromEnv", () => {
  assertEquals(clipRequired("frames", true), false);
  assertEquals(clipRequired("gemini", false), false);
  assertEquals(clipRequired("both", true), true);
  const env: Record<string, string> = { AI_VIDEO_ENGINE: "both", GEMINI_API_KEY: "  " };
  assertEquals(engineConfigFromEnv((k) => env[k]), { engine: "both", hasGeminiKey: false });
});
