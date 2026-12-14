import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  ANDROID_PUBLISHER_SCOPE,
  buildJwtClaims,
  allowedPackageNames,
  googlePlayConfigFromEnv,
  interpretProductPurchase,
  interpretSubscriptionV2,
  parseServiceAccount,
  productPurchaseUrl,
  signServiceAccountJwt,
  subscriptionV2Url,
  verifyPlayProduct,
  verifyPlaySubscription,
  type GooglePlayConfig,
} from "./googlePlay.ts";

const NOW = Date.parse("2026-11-09T12:00:00Z");
const FUTURE = "2026-12-09T12:00:00Z";
const PAST = "2026-10-09T12:00:00Z";

async function makeTestKey() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let bin = "";
  for (const b of pkcs8) bin += String.fromCharCode(b);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
  return { pem, publicKey: pair.publicKey };
}

const b64urlDecode = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

Deno.test("parseServiceAccount: rejects missing/invalid JSON and keys", () => {
  assertEquals(parseServiceAccount(undefined), null);
  assertEquals(parseServiceAccount("  "), null);
  assertEquals(parseServiceAccount("{not json"), null);
  assertEquals(parseServiceAccount(JSON.stringify({ client_email: "a@b.c" })), null);
  assertEquals(parseServiceAccount(JSON.stringify({ client_email: "a@b.c", private_key: "nope" })), null);
  const sa = parseServiceAccount(JSON.stringify({ client_email: "a@b.c", private_key: "-----BEGIN PRIVATE KEY-----x" }));
  assertEquals(sa?.client_email, "a@b.c");
  assertEquals(sa?.token_uri, "https://oauth2.googleapis.com/token");
});

Deno.test("googlePlayConfigFromEnv: null unless both env values are set", () => {
  const json = JSON.stringify({ client_email: "a@b.c", private_key: "-----BEGIN PRIVATE KEY-----x" });
  assertEquals(googlePlayConfigFromEnv(() => undefined), null);
  assertEquals(googlePlayConfigFromEnv((k) => (k === "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON" ? json : undefined)), null);
  assertEquals(googlePlayConfigFromEnv((k) => (k === "GOOGLE_PLAY_PACKAGE_NAME" ? "com.x" : undefined)), null);
  const cfg = googlePlayConfigFromEnv((k) =>
    k === "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON" ? json : k === "GOOGLE_PLAY_PACKAGE_NAME" ? " com.barrelconnectpro.app " : undefined
  );
  assertEquals(cfg?.packageName, "com.barrelconnectpro.app");
});

Deno.test("URL builders encode package, product and token", () => {
  assertEquals(
    subscriptionV2Url("com.x", "a/b"),
    "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.x/purchases/subscriptionsv2/tokens/a%2Fb",
  );
  assertEquals(
    productPurchaseUrl("com.x", "bc_credits_5", "t"),
    "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.x/purchases/products/bc_credits_5/tokens/t",
  );
});

Deno.test("buildJwtClaims: scope, audience and 1h expiry", () => {
  const c = buildJwtClaims({ client_email: "sa@x", private_key: "", token_uri: "https://tok" }, 1000);
  assertEquals(c, { iss: "sa@x", scope: ANDROID_PUBLISHER_SCOPE, aud: "https://tok", iat: 1000, exp: 4600 });
});

Deno.test("signServiceAccountJwt: valid RS256 signature (also with escaped \\n keys)", async () => {
  const { pem, publicKey } = await makeTestKey();
  for (const key of [pem, pem.replace(/\n/g, "\\n")]) {
    const jwt = await signServiceAccountJwt({ client_email: "sa@x", private_key: key, token_uri: "https://tok" }, 1000);
    const [h, p, s] = jwt.split(".");
    assertEquals(JSON.parse(new TextDecoder().decode(b64urlDecode(h))), { alg: "RS256", typ: "JWT" });
    assertEquals(JSON.parse(new TextDecoder().decode(b64urlDecode(p))).iss, "sa@x");
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      b64urlDecode(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    assert(ok);
  }
});

Deno.test("interpretSubscriptionV2: active / grace / canceled-not-expired are active", () => {
  const base = { lineItems: [{ productId: "bc_premium_monthly", expiryTime: FUTURE, autoRenewingPlan: { autoRenewEnabled: true } }] };
  const a = interpretSubscriptionV2({ ...base, subscriptionState: "SUBSCRIPTION_STATE_ACTIVE" }, NOW);
  assertEquals([a.isActive, a.status, a.productId, a.autoRenewing], [true, "active", "bc_premium_monthly", true]);
  assertEquals(interpretSubscriptionV2({ ...base, subscriptionState: "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" }, NOW).isActive, true);
  const c = interpretSubscriptionV2({ ...base, subscriptionState: "SUBSCRIPTION_STATE_CANCELED" }, NOW);
  assertEquals([c.isActive, c.status], [true, "canceled"]);
});

Deno.test("interpretSubscriptionV2: expired, on hold, paused, pending are not active", () => {
  const past = { lineItems: [{ productId: "p", expiryTime: PAST }] };
  const fut = { lineItems: [{ productId: "p", expiryTime: FUTURE }] };
  assertEquals(interpretSubscriptionV2({ ...past, subscriptionState: "SUBSCRIPTION_STATE_ACTIVE" }, NOW).status, "expired");
  assertEquals(interpretSubscriptionV2({ ...past, subscriptionState: "SUBSCRIPTION_STATE_ACTIVE" }, NOW).isActive, false);
  assertEquals(interpretSubscriptionV2({ ...past, subscriptionState: "SUBSCRIPTION_STATE_CANCELED" }, NOW).isActive, false);
  for (const [state, status] of [
    ["SUBSCRIPTION_STATE_ON_HOLD", "on_hold"],
    ["SUBSCRIPTION_STATE_PAUSED", "paused"],
    ["SUBSCRIPTION_STATE_PENDING", "pending"],
    ["SUBSCRIPTION_STATE_EXPIRED", "expired"],
    ["SOMETHING_NEW", "unknown"],
  ]) {
    const r = interpretSubscriptionV2({ ...fut, subscriptionState: state }, NOW);
    assertEquals([r.isActive, r.status], [false, status]);
  }
  const none = interpretSubscriptionV2({ subscriptionState: "SUBSCRIPTION_STATE_ACTIVE" }, NOW);
  assertEquals([none.isActive, none.expiresAt, none.productId], [false, null, null]);
});

Deno.test("interpretSubscriptionV2: picks the longest line item and reads ids", () => {
  const r = interpretSubscriptionV2({
    subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
    latestOrderId: "GPA.1-2-3..0",
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
    externalAccountIdentifiers: { obfuscatedExternalAccountId: "uuid-1" },
    testPurchase: {},
    lineItems: [{ productId: "short", expiryTime: PAST }, { productId: "long", expiryTime: FUTURE }],
  }, NOW);
  assertEquals(
    [r.productId, r.orderId, r.obfuscatedAccountId, r.acknowledged, r.isTest, r.expiresAt],
    ["long", "GPA.1-2-3..0", "uuid-1", true, true, new Date(FUTURE).toISOString()],
  );
});

Deno.test("interpretProductPurchase: purchaseState and test flag", () => {
  const p = interpretProductPurchase({ purchaseState: 0, orderId: "GPA.9", purchaseTimeMillis: "1700000000000", obfuscatedExternalAccountId: "u" });
  assertEquals([p.purchased, p.orderId, p.purchaseTimeMs, p.obfuscatedAccountId, p.isTest], [true, "GPA.9", 1700000000000, "u", false]);
  assertEquals(interpretProductPurchase({ purchaseState: 1 }).purchased, false);
  assertEquals(interpretProductPurchase({ purchaseState: 2 }).purchased, false);
  assertEquals(interpretProductPurchase({ purchaseState: 0, purchaseType: 0 }).isTest, true);
});

async function testConfig(): Promise<GooglePlayConfig> {
  const { pem } = await makeTestKey();
  return { packageName: "com.x", serviceAccount: { client_email: "sa@x", private_key: pem, token_uri: "https://tok" } };
}

Deno.test("verifyPlaySubscription: token exchange then subscriptionsv2 GET (mocked)", async () => {
  const cfg = await testConfig();
  const calls: string[] = [];
  const fetchMock = (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url === "https://tok") {
      assertEquals(init?.method, "POST");
      assert(String(init?.body).includes("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer"));
      return Promise.resolve(Response.json({ access_token: "at" }));
    }
    assertEquals((init?.headers as Record<string, string>).Authorization, "Bearer at");
    return Promise.resolve(Response.json({
      subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
      lineItems: [{ productId: "bc_premium_yearly", expiryTime: "2099-01-01T00:00:00Z" }],
    }));
  };
  const r = await verifyPlaySubscription(cfg, "tok123", fetchMock);
  assertEquals([r.isActive, r.productId], [true, "bc_premium_yearly"]);
  assertEquals(calls, ["https://tok", subscriptionV2Url("com.x", "tok123")]);
});

Deno.test("verifyPlayProduct / auth failures throw and grant nothing (mocked)", async () => {
  const cfg = await testConfig();
  const okToken = (url: string) =>
    url === "https://tok" ? Promise.resolve(Response.json({ access_token: "at" })) : Promise.resolve(new Response("gone", { status: 410 }));
  await assertRejects(() => verifyPlayProduct(cfg, "bc_credits_1", "t", okToken), Error, "410");
  const badAuth = () => Promise.resolve(new Response("no", { status: 401 }));
  await assertRejects(() => verifyPlaySubscription(cfg, "t", badAuth), Error, "Google auth failed");
  const noToken = () => Promise.resolve(Response.json({}));
  await assertRejects(() => verifyPlaySubscription(cfg, "t", noToken), Error, "no access token");
});


Deno.test("googlePlayConfigFromEnv: comma-separated packages pick the requested app, default to the first", () => {
  const json = JSON.stringify({
    client_email: "a@b.iam",
    private_key: "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----",
  });
  const env = (k: string) =>
    k === "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON" ? json : k === "GOOGLE_PLAY_PACKAGE_NAME" ? "com.a, pro.b" : undefined;
  assertEquals(googlePlayConfigFromEnv(env)?.packageName, "com.a");
  assertEquals(googlePlayConfigFromEnv(env, "pro.b")?.packageName, "pro.b");
  assertEquals(googlePlayConfigFromEnv(env, "evil.app")?.packageName, "com.a");
  assertEquals(allowedPackageNames(env), ["com.a", "pro.b"]);
});
