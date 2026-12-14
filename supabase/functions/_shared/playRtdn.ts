/**
 * Google Play Real-time Developer Notifications (RTDN) — pure logic.
 *
 * Google publishes a notice to a Pub/Sub topic whenever an Android
 * subscription renews, is canceled, expires, is revoked, goes on hold, etc.,
 * and when a purchase is refunded ("voided"). A Pub/Sub push subscription
 * POSTs each notice to the `google-play-rtdn` edge function, which uses this
 * module. Nothing runs until one of these is set (see IAP_SETUP.md):
 *
 *   GOOGLE_PLAY_RTDN_AUDIENCE               expected `aud` of the Google-signed
 *                                           OIDC token Pub/Sub attaches
 *                                           (authenticated push)
 *   GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL  optional: the push service
 *                                           account; token `email` must match
 *   GOOGLE_PLAY_RTDN_TOKEN                  shared secret, sent as ?token=...
 *                                           on the push endpoint URL
 *
 * If both AUDIENCE and TOKEN are set, BOTH checks must pass. If neither is
 * set the function answers 503 and changes nothing.
 *
 * Google is never trusted on the notice alone: every subscription notice is
 * re-checked with the Play Developer API (subscriptionsv2) before anything is
 * written. Unknown purchases are never turned into Premium here; the app's
 * own purchase check creates the first row, these notices only keep it fresh.
 */
import type { PlayProductPurchase, PlaySubscription } from "./googlePlay.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export type RtdnAuthConfig = {
  audience: string | null;
  serviceAccountEmail: string | null;
  token: string | null;
};

export function rtdnAuthConfigFromEnv(get: (k: string) => string | undefined): RtdnAuthConfig | null {
  const v = (k: string) => {
    const s = (get(k) ?? "").trim();
    return s ? s : null;
  };
  const cfg = {
    audience: v("GOOGLE_PLAY_RTDN_AUDIENCE"),
    serviceAccountEmail: v("GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL"),
    token: v("GOOGLE_PLAY_RTDN_TOKEN"),
  };
  return cfg.audience || cfg.token ? cfg : null;
}

/** Length-safe constant-time string compare. */
export function constantTimeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Google OIDC token (Pub/Sub authenticated push)
// ---------------------------------------------------------------------------
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const CLOCK_SKEW_SEC = 300;

type Jwk = JsonWebKey & { kid?: string };
let jwksCache: { keys: Jwk[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000;

/** Test hook. */
export function clearJwksCache(): void {
  jwksCache = null;
}

async function getGoogleJwks(fetchImpl: FetchLike, forceRefresh = false): Promise<Jwk[]> {
  if (!forceRefresh && jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) return jwksCache.keys;
  const res = await fetchImpl(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error(`Google certs fetch failed: ${res.status}`);
  const j = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(j.keys) ? j.keys : [];
  jwksCache = { keys, fetchedAt: Date.now() };
  return keys;
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJsonDecode<T>(s: string): T {
  return JSON.parse(new TextDecoder().decode(b64urlDecode(s))) as T;
}

export type OidcClaims = {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean | string;
  sub?: string;
};

/**
 * Verify a Google-signed ID token: RS256 signature against Google's public
 * certs, issuer, audience, expiry and (optionally) the service account email.
 * Throws with a short reason on any failure.
 */
export async function verifyGoogleOidcToken(
  jwt: string,
  expected: { audience: string; email?: string | null },
  fetchImpl: FetchLike = fetch,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<OidcClaims> {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new Error("malformed token");
  let header: { alg?: string; kid?: string };
  let claims: OidcClaims;
  try {
    header = b64urlJsonDecode(parts[0]);
    claims = b64urlJsonDecode(parts[1]);
  } catch {
    throw new Error("malformed token");
  }
  if (header.alg !== "RS256") throw new Error("unexpected algorithm");
  if (!header.kid) throw new Error("token has no key id");

  let keys = await getGoogleJwks(fetchImpl);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    // Google rotates keys; refresh once before giving up.
    keys = await getGoogleJwks(fetchImpl, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error("unknown signing key");

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlDecode(parts[2]) as BufferSource,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new Error("bad signature");

  if (!claims.iss || !GOOGLE_ISSUERS.has(claims.iss)) throw new Error("wrong issuer");
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.includes(expected.audience)) throw new Error("wrong audience");
  if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SEC < nowSec) throw new Error("token expired");
  if (typeof claims.iat === "number" && claims.iat - CLOCK_SKEW_SEC > nowSec) throw new Error("token issued in the future");
  if (expected.email) {
    const verified = claims.email_verified === true || claims.email_verified === "true";
    if (claims.email !== expected.email || !verified) throw new Error("wrong service account");
  }
  return claims;
}

export type RtdnAuthResult =
  | { ok: true; methods: Array<"oidc" | "token"> }
  | { ok: false; status: 401 | 403 | 503; reason: string };

/** Check the incoming push request against whatever the env switched on. */
export async function authorizeRtdnRequest(
  req: { url: string; headers: Headers },
  cfg: RtdnAuthConfig | null,
  fetchImpl: FetchLike = fetch,
  nowSec?: number,
): Promise<RtdnAuthResult> {
  if (!cfg) return { ok: false, status: 503, reason: "disabled" };
  const methods: Array<"oidc" | "token"> = [];

  if (cfg.token) {
    let given = "";
    try {
      given = new URL(req.url).searchParams.get("token") ?? "";
    } catch {
      given = "";
    }
    if (!given || !constantTimeEqual(given, cfg.token)) {
      return { ok: false, status: 403, reason: "bad token" };
    }
    methods.push("token");
  }

  if (cfg.audience) {
    const auth = req.headers.get("authorization") ?? "";
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (!m) return { ok: false, status: 401, reason: "missing bearer token" };
    try {
      await verifyGoogleOidcToken(m[1].trim(), { audience: cfg.audience, email: cfg.serviceAccountEmail }, fetchImpl, nowSec);
    } catch (e) {
      return { ok: false, status: 401, reason: `oidc: ${e instanceof Error ? e.message : String(e)}` };
    }
    methods.push("oidc");
  }
  return { ok: true, methods };
}

// ---------------------------------------------------------------------------
// Notice decoding
// ---------------------------------------------------------------------------
export type DeveloperNotification = {
  version?: string;
  packageName?: string;
  eventTimeMillis?: string;
  subscriptionNotification?: { version?: string; notificationType?: number; purchaseToken?: string; subscriptionId?: string };
  oneTimeProductNotification?: { version?: string; notificationType?: number; purchaseToken?: string; sku?: string };
  voidedPurchaseNotification?: { purchaseToken?: string; orderId?: string; productType?: number; refundType?: number };
  testNotification?: { version?: string };
};

export type DecodedPush = {
  messageId: string;
  publishTime: string | null;
  notification: DeveloperNotification;
};

/** Pub/Sub push envelope -> DeveloperNotification. Throws on malformed input. */
export function decodePushBody(body: unknown): DecodedPush {
  const msg = (body as { message?: Record<string, unknown> } | null)?.message;
  if (!msg || typeof msg !== "object") throw new Error("missing message");
  const messageId = String(msg.messageId ?? msg.message_id ?? "").trim();
  if (!messageId) throw new Error("missing messageId");
  const data = typeof msg.data === "string" ? msg.data : "";
  if (!data) throw new Error("missing data");
  let notification: DeveloperNotification;
  try {
    const bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    notification = JSON.parse(new TextDecoder().decode(bytes)) as DeveloperNotification;
  } catch {
    throw new Error("data is not base64 JSON");
  }
  if (!notification || typeof notification !== "object") throw new Error("data is not an object");
  const publishTime = typeof msg.publishTime === "string" ? msg.publishTime
    : typeof msg.publish_time === "string" ? msg.publish_time as string : null;
  return { messageId, publishTime, notification };
}

export const SUBSCRIPTION_NOTIFICATION_TYPES: Record<number, string> = {
  1: "SUBSCRIPTION_RECOVERED",
  2: "SUBSCRIPTION_RENEWED",
  3: "SUBSCRIPTION_CANCELED",
  4: "SUBSCRIPTION_PURCHASED",
  5: "SUBSCRIPTION_ON_HOLD",
  6: "SUBSCRIPTION_IN_GRACE_PERIOD",
  7: "SUBSCRIPTION_RESTARTED",
  8: "SUBSCRIPTION_PRICE_CHANGE_CONFIRMED",
  9: "SUBSCRIPTION_DEFERRED",
  10: "SUBSCRIPTION_PAUSED",
  11: "SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED",
  12: "SUBSCRIPTION_REVOKED",
  13: "SUBSCRIPTION_EXPIRED",
  19: "SUBSCRIPTION_PRICE_CHANGE_UPDATED",
  20: "SUBSCRIPTION_PENDING_PURCHASE_CANCELED",
};

export const ONE_TIME_NOTIFICATION_TYPES: Record<number, string> = {
  1: "ONE_TIME_PRODUCT_PURCHASED",
  2: "ONE_TIME_PRODUCT_CANCELED",
};

export type ClassifiedNotice =
  | { kind: "test"; typeName: "TEST_NOTIFICATION" }
  | { kind: "subscription"; typeName: string; notificationType: number; purchaseToken: string; subscriptionId: string | null }
  | { kind: "one_time"; typeName: string; purchaseToken: string | null; sku: string | null }
  | {
    kind: "voided";
    typeName: "VOIDED_PURCHASE";
    purchaseToken: string | null;
    orderId: string | null;
    /** 1 = subscription, 2 = one-time product. */
    productType: number | null;
    refundType: number | null;
  }
  | { kind: "unknown"; typeName: string };

export function classifyNotification(n: DeveloperNotification): ClassifiedNotice {
  if (n.testNotification) return { kind: "test", typeName: "TEST_NOTIFICATION" };
  const s = n.subscriptionNotification;
  if (s) {
    const t = Number(s.notificationType);
    const token = typeof s.purchaseToken === "string" ? s.purchaseToken.trim() : "";
    if (!token) return { kind: "unknown", typeName: "SUBSCRIPTION_NO_TOKEN" };
    return {
      kind: "subscription",
      typeName: SUBSCRIPTION_NOTIFICATION_TYPES[t] ?? `SUBSCRIPTION_TYPE_${t}`,
      notificationType: t,
      purchaseToken: token,
      subscriptionId: typeof s.subscriptionId === "string" ? s.subscriptionId : null,
    };
  }
  const v = n.voidedPurchaseNotification;
  if (v) {
    const pt = Number(v.productType);
    const rt = Number(v.refundType);
    return {
      kind: "voided",
      typeName: "VOIDED_PURCHASE",
      purchaseToken: typeof v.purchaseToken === "string" && v.purchaseToken.trim() ? v.purchaseToken.trim() : null,
      orderId: typeof v.orderId === "string" && v.orderId.trim() ? v.orderId.trim() : null,
      productType: Number.isFinite(pt) ? pt : null,
      refundType: Number.isFinite(rt) ? rt : null,
    };
  }
  const o = n.oneTimeProductNotification;
  if (o) {
    const t = Number(o.notificationType);
    return {
      kind: "one_time",
      typeName: ONE_TIME_NOTIFICATION_TYPES[t] ?? `ONE_TIME_TYPE_${t}`,
      purchaseToken: typeof o.purchaseToken === "string" ? o.purchaseToken : null,
      sku: typeof o.sku === "string" ? o.sku : null,
    };
  }
  return { kind: "unknown", typeName: "UNKNOWN" };
}

// ---------------------------------------------------------------------------
// Applying a notice
// ---------------------------------------------------------------------------
export const basePlayOrderId = (orderId: string | null | undefined): string | null =>
  orderId ? orderId.replace(/\.\.\d+$/, "") : null;

/** Google answered "this purchase does not exist / is too old": retrying will not help. */
export function isPermanentPlayError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /\((400|404|410)\)/.test(m);
}

export type StoredSubscription = {
  id: string;
  user_id: string | null;
  original_transaction_id: string;
  latest_transaction_id: string | null;
  product_id: string;
};

export type StoredPackTransaction = {
  user_id: string | null;
  product_id: string;
  transaction_id: string;
};

/** Everything that touches Google or the database, injected so tests can mock it. */
export type RtdnDeps = {
  verifySubscription(purchaseToken: string): Promise<PlaySubscription>;
  verifyProduct(productId: string, purchaseToken: string): Promise<PlayProductPurchase>;
  findSubscription(by: { purchaseTokens: string[]; originalTransactionId: string | null }): Promise<StoredSubscription | null>;
  updateSubscription(id: string, fields: Record<string, unknown>): Promise<void>;
  upsertTransaction(row: Record<string, unknown>): Promise<void>;
  syncPremium(userId: string): Promise<void>;
  findPackTransaction(by: { orderId: string | null; purchaseToken: string | null }): Promise<StoredPackTransaction | null>;
  markTransactionRevoked(transactionId: string, revokedAtIso: string): Promise<void>;
  revokeCredits(sourceReference: string, reason: string, metadata: Record<string, unknown>): Promise<{
    revoked: boolean;
    reason: string;
    credits_revoked: number;
  }>;
  isCreditPack(productId: string): boolean;
  now?: () => Date;
};

export type RtdnOutcome = {
  result: "processed" | "ignored" | "unmatched";
  detail: string;
  userId?: string | null;
  originalTransactionId?: string | null;
  transactionId?: string | null;
};

/** Fields written to iap_subscriptions after re-checking with Google. */
export function subscriptionUpdateFields(
  sub: PlaySubscription,
  notice: { typeName: string; revoked: boolean },
  stored: StoredSubscription,
  purchaseToken: string,
  nowIso: string,
): Record<string, unknown> {
  const revoked = notice.revoked && !sub.isActive;
  const fields: Record<string, unknown> = {
    purchase_token: purchaseToken,
    latest_transaction_id: sub.orderId ?? stored.latest_transaction_id ?? stored.original_transaction_id,
    status: revoked ? "revoked" : sub.status,
    is_active: revoked ? false : sub.isActive,
    auto_renew_status: sub.autoRenewing,
    expires_at: sub.expiresAt,
    environment: sub.isTest ? "Sandbox" : "Production",
    raw_latest_transaction: sub.raw,
    last_notification_type: notice.typeName,
    last_notification_subtype: "GOOGLE_PLAY_RTDN",
  };
  if (sub.productId) fields.product_id = sub.productId;
  if (revoked) fields.revoked_at = nowIso;
  if (sub.status === "canceled" || (notice.typeName === "SUBSCRIPTION_CANCELED")) fields.canceled_at = nowIso;
  return fields;
}

async function applySubscriptionNotice(
  purchaseToken: string,
  typeName: string,
  revokedNotice: boolean,
  deps: RtdnDeps,
  orderIdHint: string | null = null,
): Promise<RtdnOutcome> {
  const sub = await deps.verifySubscription(purchaseToken);
  const linked = typeof sub.raw.linkedPurchaseToken === "string" ? sub.raw.linkedPurchaseToken : null;
  const originalTx = basePlayOrderId(sub.orderId) ?? basePlayOrderId(orderIdHint);
  const stored = await deps.findSubscription({
    purchaseTokens: [purchaseToken, ...(linked ? [linked] : [])],
    originalTransactionId: originalTx,
  });
  if (!stored) {
    return {
      result: "unmatched",
      detail: `no stored subscription for this purchase (${typeName}); the app's purchase check creates it`,
      originalTransactionId: originalTx,
      transactionId: sub.orderId,
    };
  }
  if (sub.obfuscatedAccountId && stored.user_id && sub.obfuscatedAccountId !== stored.user_id) {
    return {
      result: "ignored",
      detail: "purchase account does not match the stored subscription owner",
      userId: stored.user_id,
      originalTransactionId: stored.original_transaction_id,
    };
  }
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const fields = subscriptionUpdateFields(sub, { typeName, revoked: revokedNotice }, stored, purchaseToken, nowIso);
  await deps.updateSubscription(stored.id, fields);
  if (sub.orderId) {
    await deps.upsertTransaction({
      user_id: stored.user_id,
      subscription_id: stored.id,
      platform: "android",
      store: "google_play",
      product_id: sub.productId ?? stored.product_id,
      transaction_id: sub.orderId,
      original_transaction_id: stored.original_transaction_id,
      purchase_token: purchaseToken,
      purchase_date: sub.startAt,
      expires_date: sub.expiresAt,
      revocation_date: fields.revoked_at ?? null,
      environment: fields.environment,
      raw_payload: sub.raw,
    });
  }
  if (stored.user_id) await deps.syncPremium(stored.user_id);
  return {
    result: "processed",
    detail: `${typeName}: status=${String(fields.status)} active=${String(fields.is_active)}`,
    userId: stored.user_id,
    originalTransactionId: stored.original_transaction_id,
    transactionId: sub.orderId,
  };
}

async function applyVoidedPack(
  notice: Extract<ClassifiedNotice, { kind: "voided" }>,
  deps: RtdnDeps,
): Promise<RtdnOutcome> {
  const tx = await deps.findPackTransaction({ orderId: notice.orderId, purchaseToken: notice.purchaseToken });
  if (tx && !deps.isCreditPack(tx.product_id)) {
    return { result: "ignored", detail: `voided one-time product ${tx.product_id} is not a credit pack` };
  }
  // Grant references written by iap-verify-client-purchase: google_play:<orderId | gp_token:<token>>.
  const refs = tx
    ? [`google_play:${tx.transaction_id}`]
    : [
      ...(notice.orderId ? [`google_play:${notice.orderId}`] : []),
      ...(notice.purchaseToken ? [`google_play:gp_token:${notice.purchaseToken}`] : []),
    ];
  if (refs.length === 0) return { result: "ignored", detail: "voided purchase without order id or token" };

  // Re-check with Google for the record; the void notice itself is authoritative.
  let recheck: string = "not_checked";
  if (tx && notice.purchaseToken) {
    try {
      const p = await deps.verifyProduct(tx.product_id, notice.purchaseToken);
      recheck = p.purchased ? "still_purchased" : `purchase_state_${String(p.raw.purchaseState ?? "unknown")}`;
    } catch (e) {
      recheck = `recheck_failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
    }
  }
  const metadata = { source: "google_play_rtdn", order_id: notice.orderId, refund_type: notice.refundType, recheck };
  for (const ref of refs) {
    const r = await deps.revokeCredits(ref, "google_play_voided_purchase", metadata);
    if (r.reason === "grant_not_found") continue;
    const nowIso = (deps.now?.() ?? new Date()).toISOString();
    if (tx) await deps.markTransactionRevoked(tx.transaction_id, nowIso);
    return {
      result: "processed",
      detail: `voided credit pack: ${r.reason}, ${r.credits_revoked} credit(s) taken back`,
      userId: tx?.user_id ?? null,
      transactionId: tx?.transaction_id ?? notice.orderId,
    };
  }
  return {
    result: "unmatched",
    detail: "voided one-time purchase with no matching credit grant",
    transactionId: notice.orderId,
  };
}

/** Apply one decoded notice. Throws on transient errors (caller answers 5xx so Pub/Sub retries). */
export async function processNotification(
  n: DeveloperNotification,
  expectedPackageName: string,
  deps: RtdnDeps,
): Promise<RtdnOutcome> {
  if (n.packageName && n.packageName !== expectedPackageName) {
    return { result: "ignored", detail: `notice for another app (${n.packageName})` };
  }
  const c = classifyNotification(n);
  switch (c.kind) {
    case "test":
      return { result: "ignored", detail: "test notification received" };
    case "unknown":
      return { result: "ignored", detail: `unsupported notice ${c.typeName}` };
    case "one_time":
      // Credit packs are granted by the app's purchase check; nothing to do here.
      return { result: "ignored", detail: `${c.typeName} (packs are granted by the in-app purchase check)` };
    case "subscription":
      if (c.notificationType === 20) {
        return { result: "ignored", detail: "pending purchase canceled before it started" };
      }
      return await applySubscriptionNotice(c.purchaseToken, c.typeName, c.notificationType === 12, deps);
    case "voided":
      if (c.productType === 1) {
        if (!c.purchaseToken) return { result: "ignored", detail: "voided subscription without token" };
        return await applySubscriptionNotice(c.purchaseToken, "VOIDED_PURCHASE", true, deps, c.orderId);
      }
      return await applyVoidedPack(c, deps);
  }
}
