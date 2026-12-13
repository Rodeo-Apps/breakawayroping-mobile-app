import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  buildGeminiRequest,
  clipWindow,
  extractGeminiText,
  geminiConfigFromEnv,
  INLINE_MAX_BYTES,
  msToDuration,
  parseFallbackModel,
  parseTimeoutMs,
  runGeminiVideoAnalysis,
  videoMimeFromPath,
} from "./gemini.ts";

const CFG = { apiKey: "test-key", model: "gemini-3.8-flash", fps: 5, mediaResolution: "MEDIA_RESOLUTION_HIGH" as const };
const SCHEMA = { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] };
const OK_BODY = {
  candidates: [{ content: { parts: [{ text: "{\"summary\":" }, { text: "\"ok\"}" }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
};

type Call = { url: string; init?: RequestInit };
function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  const calls: Call[] = [];
  const f = (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(handler(url, init));
  };
  return { f, calls };
}
const json = (b: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" }, ...init });

Deno.test("config: none without key; defaults; clamps", () => {
  assertEquals(geminiConfigFromEnv(() => undefined), null);
  const env: Record<string, string> = { GEMINI_API_KEY: "k" };
  assertEquals(geminiConfigFromEnv((k) => env[k]), {
    apiKey: "k", model: "gemini-3.8-flash", fps: 5, mediaResolution: "MEDIA_RESOLUTION_HIGH",
    fallbackModel: "gemini-3.5-flash", timeoutMs: 60000,
  });
  const env2: Record<string, string> = { GEMINI_API_KEY: "k", GEMINI_VIDEO_FPS: "60", GEMINI_MEDIA_RESOLUTION: "low", GEMINI_MODEL: "m" };
  const c2 = geminiConfigFromEnv((k) => env2[k])!;
  assertEquals([c2.fps, c2.mediaResolution, c2.model], [24, "MEDIA_RESOLUTION_LOW", "m"]);
  const env3: Record<string, string> = { GEMINI_API_KEY: "k", GEMINI_VIDEO_FPS: "abc" };
  assertEquals(geminiConfigFromEnv((k) => env3[k])!.fps, 5);
});

Deno.test("offsets: duration strings and 30 s cap", () => {
  assertEquals(msToDuration(0), "0s");
  assertEquals(msToDuration(30000), "30s");
  assertEquals(msToDuration(1500), "1.5s");
  assertEquals(clipWindow(undefined, undefined), { startMs: 0, endMs: 30000 });
  assertEquals(clipWindow(2000, 90000), { startMs: 2000, endMs: 32000 });
  assertEquals(clipWindow(0, 17000), { startMs: 0, endMs: 17000 });
});

Deno.test("buildGeminiRequest: inline video with fps, offsets, schema, resolution", () => {
  const req = buildGeminiRequest({
    prompt: "coach this", schema: SCHEMA, video: { inlineBase64: "AAA", mimeType: "video/mp4" },
    fps: 5, mediaResolution: "MEDIA_RESOLUTION_HIGH", startMs: 0, endMs: 21000,
  }) as any;
  const parts = req.contents[0].parts;
  assertEquals(parts[0].inlineData, { mimeType: "video/mp4", data: "AAA" });
  assertEquals(parts[0].videoMetadata, { fps: 5, startOffset: "0s", endOffset: "21s" });
  assertEquals(parts[1].text, "coach this");
  assertEquals(req.generationConfig.responseMimeType, "application/json");
  assertEquals(req.generationConfig.responseJsonSchema, SCHEMA);
  assertEquals(req.generationConfig.mediaResolution, "MEDIA_RESOLUTION_HIGH");
  assertEquals(req.generationConfig.maxOutputTokens, 8192);
  assertEquals(req.generationConfig.temperature, 0.3);
});

Deno.test("buildGeminiRequest: File API reference", () => {
  const req = buildGeminiRequest({
    prompt: "p", schema: SCHEMA, video: { fileUri: "https://files/abc", mimeType: "video/quicktime" },
    fps: 1, mediaResolution: "MEDIA_RESOLUTION_LOW",
  }) as any;
  assertEquals(req.contents[0].parts[0].fileData, { mimeType: "video/quicktime", fileUri: "https://files/abc" });
  assertEquals(req.contents[0].parts[0].videoMetadata.endOffset, "30s");
});

Deno.test("extractGeminiText: joins parts, skips thoughts, throws on block/empty", () => {
  assertEquals(extractGeminiText(OK_BODY), "{\"summary\":\"ok\"}");
  assertEquals(
    extractGeminiText({ candidates: [{ content: { parts: [{ text: "think", thought: true }, { text: "{}" }] } }] }),
    "{}",
  );
  let threw = false;
  try { extractGeminiText({ promptFeedback: { blockReason: "SAFETY" } }); } catch { threw = true; }
  assert(threw);
  threw = false;
  try { extractGeminiText({ candidates: [{ content: { parts: [] }, finishReason: "MAX_TOKENS" }] }); } catch { threw = true; }
  assert(threw);
});

Deno.test("runGeminiVideoAnalysis: small clip goes inline, key in header not URL", async () => {
  const { f, calls } = mockFetch(() => json(OK_BODY));
  const r = await runGeminiVideoAnalysis(
    { bytes: new Uint8Array([1, 2, 3]), mimeType: "video/mp4", prompt: "p", schema: SCHEMA, endMs: 12000 },
    CFG, f,
  );
  assertEquals(r.text, "{\"summary\":\"ok\"}");
  assertEquals(r.transport, "inline");
  assertEquals(r.usage, OK_BODY.usageMetadata);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
  assert(!calls[0].url.includes("test-key"));
  assertEquals((calls[0].init!.headers as Record<string, string>)["x-goog-api-key"], "test-key");
  const sent = JSON.parse(String(calls[0].init!.body));
  assertEquals(sent.contents[0].parts[0].inlineData.data, "AQID");
  assertEquals(sent.contents[0].parts[0].videoMetadata, { fps: 5, startOffset: "0s", endOffset: "12s" });
});

Deno.test("runGeminiVideoAnalysis: large clip uses the File API and waits for ACTIVE", async () => {
  let polls = 0;
  const { f, calls } = mockFetch((url) => {
    if (url.endsWith("/upload/v1beta/files")) {
      return new Response("{}", { status: 200, headers: { "x-goog-upload-url": "https://upload.example/session1" } });
    }
    if (url === "https://upload.example/session1") {
      return json({ file: { name: "files/abc", uri: "https://files/abc", state: "PROCESSING" } });
    }
    if (url.endsWith("/v1beta/files/abc")) {
      polls++;
      return json({ name: "files/abc", uri: "https://files/abc", state: polls >= 2 ? "ACTIVE" : "PROCESSING" });
    }
    return json(OK_BODY);
  });
  const big = new Uint8Array(INLINE_MAX_BYTES + 1);
  const r = await runGeminiVideoAnalysis(
    { bytes: big, mimeType: "video/mp4", prompt: "p", schema: SCHEMA }, CFG, f, { pollMs: 0, maxPolls: 5 },
  );
  assertEquals(r.transport, "file_api");
  assertEquals(polls, 2);
  const startHeaders = calls[0].init!.headers as Record<string, string>;
  assertEquals(startHeaders["X-Goog-Upload-Protocol"], "resumable");
  assertEquals(startHeaders["X-Goog-Upload-Header-Content-Length"], String(big.byteLength));
  assertEquals((calls[1].init!.headers as Record<string, string>)["X-Goog-Upload-Command"], "upload, finalize");
  const gen = JSON.parse(String(calls[calls.length - 1].init!.body));
  assertEquals(gen.contents[0].parts[0].fileData.fileUri, "https://files/abc");
});

Deno.test("runGeminiVideoAnalysis: API error and failed processing throw", async () => {
  const { f } = mockFetch(() => new Response("quota", { status: 429 }));
  await assertRejects(
    () => runGeminiVideoAnalysis({ bytes: new Uint8Array([1]), mimeType: "video/mp4", prompt: "p", schema: SCHEMA }, CFG, f),
    Error,
    "429",
  );
  const { f: f2 } = mockFetch((url) => {
    if (url.endsWith("/upload/v1beta/files")) {
      return new Response("{}", { headers: { "x-goog-upload-url": "https://u/s" } });
    }
    return json({ file: { name: "files/x", uri: "u", state: "FAILED" } });
  });
  await assertRejects(
    () => runGeminiVideoAnalysis(
      { bytes: new Uint8Array(INLINE_MAX_BYTES + 1), mimeType: "video/mp4", prompt: "p", schema: SCHEMA }, CFG, f2,
      { pollMs: 0 },
    ),
    Error,
    "could not process",
  );
  await assertRejects(
    () => runGeminiVideoAnalysis({ bytes: new Uint8Array(0), mimeType: "video/mp4", prompt: "p", schema: SCHEMA }, CFG, f),
    Error,
    "empty",
  );
});

Deno.test("videoMimeFromPath", () => {
  assertEquals(videoMimeFromPath("u/1.MOV"), "video/quicktime");
  assertEquals(videoMimeFromPath("u/1.mp4"), "video/mp4");
  assertEquals(videoMimeFromPath("u/1"), "video/mp4");
});

// ---- Fallback model + timeout -------------------------------------------

const FB_CFG = { ...CFG, fallbackModel: "gemini-3.5-flash", timeoutMs: 5000 };
const CLIP = { bytes: new Uint8Array([1, 2, 3]), mimeType: "video/mp4", prompt: "p", schema: SCHEMA };
const modelOf = (url: string) => url.split("/models/")[1]?.split(":")[0];

Deno.test("config: fallback model and timeout parsing", () => {
  assertEquals(parseFallbackModel(undefined, "gemini-3.8-flash"), "gemini-3.5-flash");
  assertEquals(parseFallbackModel("  ", "gemini-3.8-flash"), "gemini-3.5-flash");
  assertEquals(parseFallbackModel("gemini-x", "gemini-3.8-flash"), "gemini-x");
  assertEquals(parseFallbackModel("none", "gemini-3.8-flash"), null);
  assertEquals(parseFallbackModel("OFF", "gemini-3.8-flash"), null);
  // Same as the main model -> pointless, so disabled.
  assertEquals(parseFallbackModel("gemini-3.5-flash", "gemini-3.5-flash"), null);
  assertEquals(parseTimeoutMs(undefined), 60000);
  assertEquals(parseTimeoutMs("abc"), 60000);
  assertEquals(parseTimeoutMs("1000"), 5000);
  assertEquals(parseTimeoutMs("45000"), 45000);
  assertEquals(parseTimeoutMs("999999"), 300000);
  const env: Record<string, string> = { GEMINI_API_KEY: "k", GEMINI_MODEL: "gemini-3.5-flash" };
  assertEquals(geminiConfigFromEnv((k) => env[k])!.fallbackModel, null);
});

for (const status of [503, 429]) {
  Deno.test(`runGeminiVideoAnalysis: ${status} on main model retries once with the fallback model`, async () => {
    const { f, calls } = mockFetch((url) =>
      modelOf(url) === "gemini-3.8-flash"
        ? new Response(JSON.stringify({ error: { code: status, message: "high demand" } }), { status })
        : json(OK_BODY)
    );
    const r = await runGeminiVideoAnalysis(CLIP, FB_CFG, f);
    assertEquals(calls.map((c) => modelOf(c.url)), ["gemini-3.8-flash", "gemini-3.5-flash"]);
    assertEquals(r.model, "gemini-3.5-flash");
    assertEquals(r.usedFallback, true);
    assertEquals(r.text, "{\"summary\":\"ok\"}");
    // Same request body to both models.
    assertEquals(calls[0].init!.body, calls[1].init!.body);
  });
}

Deno.test("runGeminiVideoAnalysis: timeout on main model -> fallback answers", async () => {
  const calls: string[] = [];
  const f = (url: string, init?: RequestInit) => {
    calls.push(modelOf(url)!);
    if (modelOf(url) === "gemini-3.5-flash") return Promise.resolve(json(OK_BODY));
    // Hang until aborted, like an overloaded model.
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  };
  const started = Date.now();
  const r = await runGeminiVideoAnalysis(CLIP, { ...FB_CFG, timeoutMs: 50 }, f);
  assert(Date.now() - started < 3000);
  assertEquals(calls, ["gemini-3.8-flash", "gemini-3.5-flash"]);
  assertEquals(r.model, "gemini-3.5-flash");
  assertEquals(r.usedFallback, true);
});

Deno.test("runGeminiVideoAnalysis: both models fail -> throws (caller falls back to frames)", async () => {
  const { f, calls } = mockFetch(() => new Response("busy", { status: 503 }));
  await assertRejects(() => runGeminiVideoAnalysis(CLIP, FB_CFG, f), Error, "503");
  assertEquals(calls.length, 2);
});

Deno.test("runGeminiVideoAnalysis: 400 is not retried on the fallback model", async () => {
  const { f, calls } = mockFetch(() => new Response("bad request", { status: 400 }));
  await assertRejects(() => runGeminiVideoAnalysis(CLIP, FB_CFG, f), Error, "400");
  assertEquals(calls.length, 1);
});

Deno.test("runGeminiVideoAnalysis: main model ok -> no fallback call", async () => {
  const { f, calls } = mockFetch(() => json(OK_BODY));
  const r = await runGeminiVideoAnalysis(CLIP, FB_CFG, f);
  assertEquals(calls.length, 1);
  assertEquals(r.model, "gemini-3.8-flash");
  assertEquals(r.usedFallback, false);
  assert(calls[0].init!.signal instanceof AbortSignal);
});
