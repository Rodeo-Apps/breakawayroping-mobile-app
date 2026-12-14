import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { interpretProductPurchase, interpretSubscriptionV2, type PlaySubscription } from "./googlePlay.ts";
import {
  authorizeRtdnRequest,
  classifyNotification,
  clearJwksCache,
  constantTimeEqual,
  decodePushBody,
  type DeveloperNotification,
  isPermanentPlayError,
  processNotification,
  rtdnAuthConfigFromEnv,
  type RtdnDeps,
  type StoredSubscription,
  verifyGoogleOidcToken,
} from "./playRtdn.ts";

const PKG = "com.barrelconnectpro.app";
const env = (m: Record<string, string>) => (k: string) => m[k];

// ---------------------------------------------------------------------------
// Test RSA key + JWKS standing in for Google's certs
// ---------------------------------------------------------------------------
const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

const keyPair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const pubJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
const otherPair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const KID = "test-kid-1";
const jwksFetch = () =>
  Promise.resolve(new Response(JSON.stringify({ keys: [{ ...pubJwk, kid: KID, alg: "RS256", use: "sig" }] })));

async function signJwt(claims: Record<string, unknown>, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}) {
  const unsigned = `${b64urlJson({ alg: opts.alg ?? "RS256", kid: opts.kid ?? KID, typ: "JWT" })}.${b64urlJson(claims)}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", opts.key ?? keyPair.privateKey, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(new Uint8Array(sig))}`;
}

const NOW = 1_800_000_000;
const AUD = "https://example.supabase.co/functions/v1/google-play-rtdn";
const SA = "rtdn-push@proj.iam.gserviceaccount.com";
const goodClaims = { iss: "https://accounts.google.com", aud: AUD, exp: NOW + 600, iat: NOW - 10, email: SA, email_verified: true };

// ---------------------------------------------------------------------------
Deno.test("rtdn config: disabled unless audience or token is set", () => {
  assertEquals(rtdnAuthConfigFromEnv(env({})), null);
  assertEquals(rtdnAuthConfigFromEnv(env({ GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL: SA })), null);
  assertEquals(rtdnAuthConfigFromEnv(env({ GOOGLE_PLAY_RTDN_TOKEN: "  " })), null);
  assertEquals(rtdnAuthConfigFromEnv(env({ GOOGLE_PLAY_RTDN_TOKEN: "s3cret" }))?.token, "s3cret");
  assertEquals(rtdnAuthConfigFromEnv(env({ GOOGLE_PLAY_RTDN_AUDIENCE: AUD }))?.audience, AUD);
});

Deno.test("constantTimeEqual", () => {
  assert(constantTimeEqual("abc", "abc"));
  assert(!constantTimeEqual("abc", "abd"));
  assert(!constantTimeEqual("abc", "abcd"));
  assert(!constantTimeEqual("", "a"));
});

Deno.test("OIDC: valid Google token accepted", async () => {
  clearJwksCache();
  const jwt = await signJwt(goodClaims);
  const claims = await verifyGoogleOidcToken(jwt, { audience: AUD, email: SA }, jwksFetch, NOW);
  assertEquals(claims.email, SA);
});

Deno.test("OIDC: wrong audience / issuer / expired / email / signature / alg rejected", async () => {
  clearJwksCache();
  const cases: Array<[Record<string, unknown>, Record<string, unknown>, string]> = [
    [{ ...goodClaims, aud: "https://other" }, {}, "wrong audience"],
    [{ ...goodClaims, iss: "https://evil.example.com" }, {}, "wrong issuer"],
    [{ ...goodClaims, exp: NOW - 1000 }, {}, "token expired"],
    [{ ...goodClaims, email: "someone@else.com" }, {}, "wrong service account"],
    [{ ...goodClaims, email_verified: false }, {}, "wrong service account"],
    [goodClaims, { key: otherPair.privateKey }, "bad signature"],
    [goodClaims, { kid: "unknown-kid" }, "unknown signing key"],
    [goodClaims, { alg: "HS256" }, "unexpected algorithm"],
  ];
  for (const [claims, opts, msg] of cases) {
    const jwt = await signJwt(claims, opts as { kid?: string; key?: CryptoKey; alg?: string });
    await assertRejects(() => verifyGoogleOidcToken(jwt, { audience: AUD, email: SA }, jwksFetch, NOW), Error, msg);
  }
  await assertRejects(() => verifyGoogleOidcToken("not.a-jwt", { audience: AUD }, jwksFetch, NOW), Error, "malformed");
});

Deno.test("authorize: disabled -> 503; token and OIDC checks", async () => {
  clearJwksCache();
  const h = (auth?: string) => new Headers(auth ? { authorization: auth } : {});
  assertEquals(await authorizeRtdnRequest({ url: "https://f/x", headers: h() }, null, jwksFetch, NOW), {
    ok: false,
    status: 503,
    reason: "disabled",
  });

  const tokenCfg = { audience: null, serviceAccountEmail: null, token: "s3cret" };
  assertEquals((await authorizeRtdnRequest({ url: "https://f/x?token=s3cret", headers: h() }, tokenCfg, jwksFetch, NOW)).ok, true);
  const badTok = await authorizeRtdnRequest({ url: "https://f/x?token=nope", headers: h() }, tokenCfg, jwksFetch, NOW);
  assertEquals(badTok.ok ? 0 : badTok.status, 403);
  const noTok = await authorizeRtdnRequest({ url: "https://f/x", headers: h() }, tokenCfg, jwksFetch, NOW);
  assertEquals(noTok.ok ? 0 : noTok.status, 403);

  const oidcCfg = { audience: AUD, serviceAccountEmail: SA, token: null };
  const jwt = await signJwt(goodClaims);
  assertEquals((await authorizeRtdnRequest({ url: "https://f/x", headers: h(`Bearer ${jwt}`) }, oidcCfg, jwksFetch, NOW)).ok, true);
  const missing = await authorizeRtdnRequest({ url: "https://f/x", headers: h() }, oidcCfg, jwksFetch, NOW);
  assertEquals(missing.ok ? 0 : missing.status, 401);
  const badJwt = await signJwt({ ...goodClaims, aud: "x" });
  const wrong = await authorizeRtdnRequest({ url: "https://f/x", headers: h(`Bearer ${badJwt}`) }, oidcCfg, jwksFetch, NOW);
  assertEquals(wrong.ok ? 0 : wrong.status, 401);

  // Both configured: both must pass.
  const bothCfg = { audience: AUD, serviceAccountEmail: SA, token: "s3cret" };
  assertEquals((await authorizeRtdnRequest({ url: "https://f/x?token=s3cret", headers: h(`Bearer ${jwt}`) }, bothCfg, jwksFetch, NOW)).ok, true);
  assertEquals((await authorizeRtdnRequest({ url: "https://f/x", headers: h(`Bearer ${jwt}`) }, bothCfg, jwksFetch, NOW)).ok, false);
  assertEquals((await authorizeRtdnRequest({ url: "https://f/x?token=s3cret", headers: h() }, bothCfg, jwksFetch, NOW)).ok, false);
});

// ---------------------------------------------------------------------------
const push = (n: DeveloperNotification, messageId = "m-1") => ({
  message: { data: btoa(JSON.stringify(n)), messageId, publishTime: "2026-11-11T10:00:00Z" },
  subscription: "projects/p/subscriptions/s",
});

Deno.test("decodePushBody + classify", () => {
  const d = decodePushBody(push({ packageName: PKG, subscriptionNotification: { notificationType: 2, purchaseToken: "tok" } }));
  assertEquals(d.messageId, "m-1");
  assertEquals(d.publishTime, "2026-11-11T10:00:00Z");
  const c = classifyNotification(d.notification);
  assertEquals(c.kind, "subscription");
  assertEquals(c.typeName, "SUBSCRIPTION_RENEWED");

  assertEquals(classifyNotification({ testNotification: { version: "1.0" } }).kind, "test");
  const v = classifyNotification({ voidedPurchaseNotification: { purchaseToken: "t", orderId: "GPA.1", productType: 2, refundType: 1 } });
  assertEquals(v.kind, "voided");
  assertEquals(classifyNotification({ oneTimeProductNotification: { notificationType: 1, sku: "bc_credits_5" } }).typeName, "ONE_TIME_PRODUCT_PURCHASED");
  assertEquals(classifyNotification({ subscriptionNotification: { notificationType: 2 } }).kind, "unknown");
  assertEquals(classifyNotification({}).kind, "unknown");

  for (const bad of [null, {}, { message: {} }, { message: { messageId: "x" } }, { message: { messageId: "x", data: "%%%" } }]) {
    let threw = false;
    try {
      decodePushBody(bad);
    } catch {
      threw = true;
    }
    assert(threw, JSON.stringify(bad));
  }
});

Deno.test("isPermanentPlayError", () => {
  assert(isPermanentPlayError(new Error("Google Play could not verify this purchase (410)")));
  assert(isPermanentPlayError(new Error("Google Play could not verify this purchase (404)")));
  assert(!isPermanentPlayError(new Error("Google Play could not verify this purchase (503)")));
  assert(!isPermanentPlayError(new Error("Google auth failed: 500")));
});

// ---------------------------------------------------------------------------
// Mock database + Google
// ---------------------------------------------------------------------------
const FUTURE = "2026-12-11T00:00:00.000Z";
const PAST = "2026-10-01T00:00:00.000Z";
const NOW_MS = Date.parse("2026-11-11T12:00:00Z");

function subV2(state: string, expiry: string, extra: Record<string, unknown> = {}): PlaySubscription {
  return interpretSubscriptionV2(
    {
      subscriptionState: state,
      latestOrderId: "GPA.1111-2222..3",
      startTime: "2026-08-11T00:00:00Z",
      lineItems: [{ productId: "bc_premium_monthly", expiryTime: expiry, autoRenewingPlan: { autoRenewEnabled: state === "SUBSCRIPTION_STATE_ACTIVE" } }],
      externalAccountIdentifiers: { obfuscatedExternalAccountId: "user-1" },
      ...extra,
    },
    NOW_MS,
  );
}

function makeDeps(opts: {
  sub?: PlaySubscription | Error;
  stored?: StoredSubscription | null;
  packTx?: { user_id: string; product_id: string; transaction_id: string } | null;
  grants?: Record<string, number>;
  balance?: number;
}) {
  const log: Array<[string, unknown]> = [];
  const revoked = new Set<string>();
  let balance = opts.balance ?? 0;
  const deps: RtdnDeps = {
    verifySubscription: (token) => {
      log.push(["verifySubscription", token]);
      return opts.sub instanceof Error ? Promise.reject(opts.sub) : Promise.resolve(opts.sub!);
    },
    verifyProduct: (productId, token) => {
      log.push(["verifyProduct", [productId, token]]);
      return Promise.resolve(interpretProductPurchase({ purchaseState: 1, orderId: "GPA.9" }));
    },
    findSubscription: (by) => {
      log.push(["findSubscription", by]);
      return Promise.resolve(opts.stored ?? null);
    },
    updateSubscription: (id, fields) => {
      log.push(["updateSubscription", { id, fields }]);
      return Promise.resolve();
    },
    upsertTransaction: (row) => {
      log.push(["upsertTransaction", row]);
      return Promise.resolve();
    },
    syncPremium: (userId) => {
      log.push(["syncPremium", userId]);
      return Promise.resolve();
    },
    findPackTransaction: (by) => {
      log.push(["findPackTransaction", by]);
      return Promise.resolve(opts.packTx ?? null);
    },
    markTransactionRevoked: (txId) => {
      log.push(["markTransactionRevoked", txId]);
      return Promise.resolve();
    },
    // Mirrors revoke_analysis_credits (migration 126): idempotent, never below zero.
    revokeCredits: (ref) => {
      log.push(["revokeCredits", ref]);
      const granted = opts.grants?.[ref];
      if (granted == null) return Promise.resolve({ revoked: false, reason: "grant_not_found", credits_revoked: 0 });
      if (revoked.has(ref)) return Promise.resolve({ revoked: false, reason: "already_revoked", credits_revoked: 0 });
      const take = Math.min(granted, Math.max(balance, 0));
      if (take <= 0) return Promise.resolve({ revoked: false, reason: "nothing_left_to_revoke", credits_revoked: 0 });
      revoked.add(ref);
      balance -= take;
      return Promise.resolve({ revoked: true, reason: "revoked", credits_revoked: take });
    },
    isCreditPack: (p) => ["bc_credits_1", "bc_credits_5", "bc_credits_10"].includes(p),
    now: () => new Date(NOW_MS),
  };
  return { deps, log, getBalance: () => balance };
}

const STORED: StoredSubscription = {
  id: "sub-row-1",
  user_id: "user-1",
  original_transaction_id: "GPA.1111-2222",
  latest_transaction_id: "GPA.1111-2222..2",
  product_id: "bc_premium_monthly",
};
const subNotice = (type: number): DeveloperNotification => ({
  packageName: PKG,
  subscriptionNotification: { notificationType: type, purchaseToken: "tok-1", subscriptionId: "bc_premium_monthly" },
});
const updateOf = (log: Array<[string, unknown]>) =>
  (log.find(([k]) => k === "updateSubscription")?.[1] as { fields: Record<string, unknown> } | undefined)?.fields;

Deno.test("RENEWED: re-checked with Google, row updated, premium synced", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_ACTIVE", FUTURE), stored: STORED });
  const out = await processNotification(subNotice(2), PKG, deps);
  assertEquals(out.result, "processed");
  assertEquals(log[0], ["verifySubscription", "tok-1"]);
  const f = updateOf(log)!;
  assertEquals(f.status, "active");
  assertEquals(f.is_active, true);
  assertEquals(f.expires_at, FUTURE);
  assertEquals(f.latest_transaction_id, "GPA.1111-2222..3");
  assertEquals(f.last_notification_type, "SUBSCRIPTION_RENEWED");
  assert(!("revoked_at" in f));
  const tx = log.find(([k]) => k === "upsertTransaction")?.[1] as Record<string, unknown>;
  assertEquals(tx.transaction_id, "GPA.1111-2222..3");
  assertEquals(tx.original_transaction_id, "GPA.1111-2222");
  assertEquals(log.at(-1), ["syncPremium", "user-1"]);
});

Deno.test("CANCELED: stays entitled until expiry, canceled_at set", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_CANCELED", FUTURE), stored: STORED });
  await processNotification(subNotice(3), PKG, deps);
  const f = updateOf(log)!;
  assertEquals(f.status, "canceled");
  assertEquals(f.is_active, true);
  assertEquals(f.auto_renew_status, false);
  assert(typeof f.canceled_at === "string");
});

Deno.test("EXPIRED / ON_HOLD: premium off", async () => {
  for (const [type, state, status] of [
    [13, "SUBSCRIPTION_STATE_EXPIRED", "expired"],
    [5, "SUBSCRIPTION_STATE_ON_HOLD", "on_hold"],
  ] as const) {
    const { deps, log } = makeDeps({ sub: subV2(state, PAST), stored: STORED });
    await processNotification(subNotice(type), PKG, deps);
    const f = updateOf(log)!;
    assertEquals(f.status, status);
    assertEquals(f.is_active, false);
    assertEquals(log.at(-1), ["syncPremium", "user-1"]);
  }
});

Deno.test("IN_GRACE_PERIOD: still active", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_IN_GRACE_PERIOD", FUTURE), stored: STORED });
  await processNotification(subNotice(6), PKG, deps);
  assertEquals(updateOf(log)!.is_active, true);
});

Deno.test("REVOKED: inactive with revoked_at", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_EXPIRED", PAST), stored: STORED });
  await processNotification(subNotice(12), PKG, deps);
  const f = updateOf(log)!;
  assertEquals(f.status, "revoked");
  assertEquals(f.is_active, false);
  assertEquals(f.revoked_at, new Date(NOW_MS).toISOString());
});

Deno.test("REVOKED notice but Google still says active: Google wins", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_ACTIVE", FUTURE), stored: STORED });
  await processNotification(subNotice(12), PKG, deps);
  const f = updateOf(log)!;
  assertEquals(f.is_active, true);
  assert(!("revoked_at" in f));
});

Deno.test("unknown purchase: nothing written (never creates Premium)", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_ACTIVE", FUTURE), stored: null });
  const out = await processNotification(subNotice(4), PKG, deps);
  assertEquals(out.result, "unmatched");
  assert(!log.some(([k]) => k === "updateSubscription" || k === "upsertTransaction" || k === "syncPremium"));
});

Deno.test("account mismatch: nothing written", async () => {
  const { deps, log } = makeDeps({
    sub: subV2("SUBSCRIPTION_STATE_ACTIVE", FUTURE),
    stored: { ...STORED, user_id: "someone-else" },
  });
  const out = await processNotification(subNotice(2), PKG, deps);
  assertEquals(out.result, "ignored");
  assert(!log.some(([k]) => k === "updateSubscription"));
});

Deno.test("upgrade: linkedPurchaseToken is used to find the stored row", async () => {
  const { deps, log } = makeDeps({
    sub: subV2("SUBSCRIPTION_STATE_ACTIVE", FUTURE, { linkedPurchaseToken: "old-tok" }),
    stored: STORED,
  });
  await processNotification(subNotice(4), PKG, deps);
  const by = log.find(([k]) => k === "findSubscription")?.[1] as { purchaseTokens: string[] };
  assertEquals(by.purchaseTokens, ["tok-1", "old-tok"]);
  assertEquals(updateOf(log)!.purchase_token, "tok-1");
});

Deno.test("Google API failure propagates (caller retries); other app / test ignored", async () => {
  const { deps } = makeDeps({ sub: new Error("Google Play could not verify this purchase (503)"), stored: STORED });
  await assertRejects(() => processNotification(subNotice(2), PKG, deps), Error, "503");

  const { deps: d2, log } = makeDeps({ stored: STORED });
  assertEquals((await processNotification({ ...subNotice(2), packageName: "com.other" }, PKG, d2)).result, "ignored");
  assertEquals((await processNotification({ packageName: PKG, testNotification: { version: "1.0" } }, PKG, d2)).result, "ignored");
  assertEquals((await processNotification(subNotice(20), PKG, d2)).result, "ignored");
  assertEquals(
    (await processNotification({ packageName: PKG, oneTimeProductNotification: { notificationType: 1, purchaseToken: "t", sku: "bc_credits_5" } }, PKG, d2)).result,
    "ignored",
  );
  assertEquals(log.length, 0);
});

Deno.test("voided credit pack: credits taken back once, never below zero", async () => {
  const notice: DeveloperNotification = {
    packageName: PKG,
    voidedPurchaseNotification: { purchaseToken: "pack-tok", orderId: "GPA.9", productType: 2, refundType: 1 },
  };
  const { deps, log, getBalance } = makeDeps({
    packTx: { user_id: "user-1", product_id: "bc_credits_5", transaction_id: "GPA.9" },
    grants: { "google_play:GPA.9": 5 },
    balance: 3, // 2 of the 5 already used
  });
  const first = await processNotification(notice, PKG, deps);
  assertEquals(first.result, "processed");
  assert(first.detail.includes("3 credit(s)"));
  assertEquals(getBalance(), 0);
  assert(log.some(([k, v]) => k === "markTransactionRevoked" && v === "GPA.9"));
  assert(log.some(([k]) => k === "verifyProduct"));

  const again = await processNotification(notice, PKG, deps);
  assert(again.detail.includes("already_revoked"));
  assertEquals(getBalance(), 0);
});

Deno.test("voided pack without stored transaction: falls back to grant references", async () => {
  const { deps, log } = makeDeps({ packTx: null, grants: { "google_play:gp_token:pack-tok": 1 }, balance: 1 });
  const out = await processNotification(
    { packageName: PKG, voidedPurchaseNotification: { purchaseToken: "pack-tok", orderId: "GPA.7", productType: 2 } },
    PKG,
    deps,
  );
  assertEquals(out.result, "processed");
  assertEquals(log.filter(([k]) => k === "revokeCredits").map(([, v]) => v), ["google_play:GPA.7", "google_play:gp_token:pack-tok"]);
});

Deno.test("voided non-pack product ignored; unknown grant unmatched", async () => {
  const { deps } = makeDeps({ packTx: { user_id: "u", product_id: "something_else", transaction_id: "GPA.5" } });
  const n = { packageName: PKG, voidedPurchaseNotification: { purchaseToken: "t", orderId: "GPA.5", productType: 2 } };
  assertEquals((await processNotification(n, PKG, deps)).result, "ignored");
  const { deps: d2 } = makeDeps({ packTx: null, grants: {} });
  assertEquals((await processNotification(n, PKG, d2)).result, "unmatched");
});

Deno.test("voided subscription: re-checked, revoked when Google says inactive", async () => {
  const { deps, log } = makeDeps({ sub: subV2("SUBSCRIPTION_STATE_EXPIRED", PAST), stored: STORED });
  const out = await processNotification(
    { packageName: PKG, voidedPurchaseNotification: { purchaseToken: "tok-1", orderId: "GPA.1111-2222..3", productType: 1 } },
    PKG,
    deps,
  );
  assertEquals(out.result, "processed");
  const f = updateOf(log)!;
  assertEquals(f.status, "revoked");
  assertEquals(f.last_notification_type, "VOIDED_PURCHASE");
});
