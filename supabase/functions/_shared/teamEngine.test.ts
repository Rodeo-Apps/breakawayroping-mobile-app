import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { planEngineRun } from "./engine.ts";
import { buildGeminiRequest, clipWindow, runGeminiVideoAnalysis } from "./gemini.ts";
import {
  buildTeamComparisonRow,
  fetchVideoBytesCapped,
  TEAM_MAX_CLIP_MS,
  teamClipWindow,
  teamEngineConfigFromEnv,
  teamVideoObjectPath,
} from "./teamEngine.ts";

const env = (m: Record<string, string>) => (k: string) => m[k];

Deno.test("team engine: default frames, independent of AI_VIDEO_ENGINE", () => {
  assertEquals(teamEngineConfigFromEnv(env({})).engine, "frames");
  assertEquals(teamEngineConfigFromEnv(env({ AI_VIDEO_ENGINE: "gemini", GEMINI_API_KEY: "k" })).engine, "frames");
  assertEquals(teamEngineConfigFromEnv(env({ AI_TEAM_VIDEO_ENGINE: " Gemini " })).engine, "gemini");
  assertEquals(teamEngineConfigFromEnv(env({ AI_TEAM_VIDEO_ENGINE: "both" })).engine, "both");
  assertEquals(teamEngineConfigFromEnv(env({ AI_TEAM_VIDEO_ENGINE: "gemnii" })).engine, "frames");
  assertEquals(teamEngineConfigFromEnv(env({})).hasGeminiKey, false);
  assertEquals(teamEngineConfigFromEnv(env({ GEMINI_API_KEY: "  " })).hasGeminiKey, false);
  assertEquals(teamEngineConfigFromEnv(env({ GEMINI_API_KEY: "k" })).hasGeminiKey, true);
});

Deno.test("team engine: gemini without key or video falls back to frames", () => {
  const noKey = planEngineRun("gemini", { hasGeminiKey: false, hasClip: true });
  assertEquals(noKey.primary, "frames");
  assert(noKey.fallbackReason);
  const noVideo = planEngineRun("both", { hasGeminiKey: true, hasClip: false });
  assertEquals(noVideo.runGemini, false);
});

Deno.test("team video object path: storage_path, legacy URLs, foreign refs", () => {
  assertEquals(teamVideoObjectPath({ storage_path: "u1/t1/a.mp4" }), "u1/t1/a.mp4");
  assertEquals(teamVideoObjectPath({ storage_path: "/u1/t1/a.mp4" }), "u1/t1/a.mp4");
  assertEquals(
    teamVideoObjectPath({ video_url: "https://x.supabase.co/storage/v1/object/public/team-videos/u1/t1/a%20b.mov" }),
    "u1/t1/a b.mov",
  );
  assertEquals(
    teamVideoObjectPath({ video_url: "https://x.supabase.co/storage/v1/object/sign/team-videos/u1/t1/a.mp4?token=abc" }),
    "u1/t1/a.mp4",
  );
  assertEquals(teamVideoObjectPath({ video_url: "u1/t1/a.mp4" }), "u1/t1/a.mp4");
  // Other bucket / external site / nothing -> null
  assertEquals(teamVideoObjectPath({ video_url: "https://x.supabase.co/storage/v1/object/public/run-clips/u1/a.mp4" }), null);
  assertEquals(teamVideoObjectPath({ video_url: "https://evil.example.com/a.mp4" }), null);
  assertEquals(teamVideoObjectPath({ storage_path: null, video_url: null }), null);
  assertEquals(teamVideoObjectPath({ storage_path: "", video_url: "" }), null);
});

Deno.test("team clip window: up to 120 s; solo default unchanged at 30 s", () => {
  assertEquals(TEAM_MAX_CLIP_MS, 120000);
  assertEquals(teamClipWindow(95000), { startMs: 0, endMs: 95000 });
  assertEquals(teamClipWindow(180000), { startMs: 0, endMs: 120000 });
  assertEquals(teamClipWindow(null), { startMs: 0, endMs: 120000 });
  assertEquals(teamClipWindow(-5), { startMs: 0, endMs: 120000 });
  assertEquals(clipWindow(0, 95000), { startMs: 0, endMs: 30000 });
  assertEquals(clipWindow(0, 95000, 120000), { startMs: 0, endMs: 95000 });
  assertEquals(clipWindow(0, 95000, Number.NaN), { startMs: 0, endMs: 30000 });
});

Deno.test("buildGeminiRequest: maxClipMs sets 120 s offsets for team videos", () => {
  const req = buildGeminiRequest({
    prompt: "p",
    schema: { type: "object" },
    video: { inlineBase64: "AA==", mimeType: "video/mp4" },
    fps: 5,
    mediaResolution: "MEDIA_RESOLUTION_HIGH",
    startMs: 0,
    endMs: 110000,
    maxClipMs: TEAM_MAX_CLIP_MS,
  }) as { contents: Array<{ parts: Array<{ videoMetadata?: Record<string, unknown> }> }> };
  assertEquals(req.contents[0].parts[0].videoMetadata, { fps: 5, startOffset: "0s", endOffset: "110s" });
});

Deno.test("runGeminiVideoAnalysis: passes maxClipMs through to the request", async () => {
  let sent: Record<string, unknown> | null = null;
  const f = (_url: string, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return Promise.resolve(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }), { status: 200 }),
    );
  };
  await runGeminiVideoAnalysis(
    { bytes: new Uint8Array([1, 2, 3]), mimeType: "video/mp4", prompt: "p", schema: {}, startMs: 0, endMs: 100000, maxClipMs: 120000 },
    { apiKey: "k", model: "m", fps: 5, mediaResolution: "MEDIA_RESOLUTION_HIGH", fallbackModel: null },
    f,
  );
  const parts = (sent as unknown as { contents: Array<{ parts: Array<{ videoMetadata?: { endOffset: string } }> }> })
    .contents[0].parts;
  assertEquals(parts[0].videoMetadata?.endOffset, "100s");
});

Deno.test("fetchVideoBytesCapped: reads small files, refuses big ones", async () => {
  const ok = await fetchVideoBytesCapped("u", 10, () => Promise.resolve(new Response(new Uint8Array([1, 2, 3]))));
  assertEquals(Array.from(ok), [1, 2, 3]);
  await assertRejects(
    () =>
      fetchVideoBytesCapped("u", 10, () =>
        Promise.resolve(new Response("x", { headers: { "content-length": "999" } }))),
    Error,
    "too large",
  );
  // No content-length but stream exceeds the cap.
  await assertRejects(
    () => fetchVideoBytesCapped("u", 4, () => Promise.resolve(new Response(new Uint8Array(10)))),
    Error,
    "too large",
  );
  await assertRejects(
    () => fetchVideoBytesCapped("u", 10, () => Promise.resolve(new Response("nope", { status: 404 }))),
    Error,
    "404",
  );
  await assertRejects(
    () => fetchVideoBytesCapped("u", 10, () => Promise.resolve(new Response(new Uint8Array(0)))),
    Error,
    "empty",
  );
});

Deno.test("buildTeamComparisonRow: team reference set, solo reference null", () => {
  const row = buildTeamComparisonRow({
    teamVideoId: "tv1",
    userId: "coach1",
    framesModel: "gpt-5.4",
    geminiModel: "gemini-3.8-flash",
    framesResult: { overall_score: 70 },
    geminiResult: null,
    framesError: null,
    geminiError: "boom",
    framesMs: 1200,
    geminiMs: null,
    geminiUsage: null,
    videoPath: "u1/t1/a.mp4",
  });
  assertEquals(row.team_video_id, "tv1");
  assertEquals(row.video_analysis_id, null);
  assertEquals(row.user_id, "coach1");
  assertEquals(row.primary_engine, "frames");
  assertEquals(row.gemini_error, "boom");
  assertEquals(row.clip_storage_path, "team-videos/u1/t1/a.mp4");
});
