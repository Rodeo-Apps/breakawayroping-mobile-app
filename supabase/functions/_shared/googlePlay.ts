/**
 * Google Play server-side purchase verification (Android Publisher API v3).
 * No RevenueCat. Configured only by env:
 *
 *   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON  full JSON key of a service account that
 *                                     has "View financial data" + "Manage orders"
 *                                     in Play Console (API access)
 *   GOOGLE_PLAY_PACKAGE_NAME          com.barrelconnectpro.app
 *
 * When either is missing nothing is granted: the caller returns
 * `google_play_not_configured`.
 *
 * `fetch` is injectable so the tests never touch the network.
 */

export const ANDROID_PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher";
export const GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token";
export const ANDROID_PUBLISHER_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ServiceAccount = { client_email: string; private_key: string; token_uri: string };

export type GooglePlayConfig = { serviceAccount: ServiceAccount; packageName: string };

export class GooglePlayNotConfiguredError extends Error {
  readonly code = "google_play_not_configured";
  constructor(detail = "Google Play verification is not configured on the server yet.") {
    super(detail);
  }
}

export function parseServiceAccount(raw: string | null | undefined): ServiceAccount | null {
  if (!raw || !raw.trim()) return null;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const email = typeof j.client_email === "string" ? j.client_email : "";
    const key = typeof j.private_key === "string" ? j.private_key : "";
    if (!email || !key.includes("PRIVATE KEY")) return null;
    const tokenUri = typeof j.token_uri === "string" && j.token_uri ? j.token_uri : GOOGLE_TOKEN_URI;
    return { client_email: email, private_key: key, token_uri: tokenUri };
  } catch {
    return null;
  }
}

/**
 * Package names this project verifies purchases for. GOOGLE_PLAY_PACKAGE_NAME may be a
 * comma-separated list (one per Rodeoapps.pro app); the first entry is the default.
 */
export function allowedPackageNames(get: (k: string) => string | undefined): string[] {
  return (get("GOOGLE_PLAY_PACKAGE_NAME") ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Null when either env value is missing or the JSON key is unusable. When the caller names
 * a package that is in the allowed list, that package is used; an unlisted name falls back
 * to the default (callers that must reject unknown packages check allowedPackageNames).
 */
export function googlePlayConfigFromEnv(
  get: (k: string) => string | undefined,
  requestedPackage?: string | null,
): GooglePlayConfig | null {
  const serviceAccount = parseServiceAccount(get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"));
  const allowed = allowedPackageNames(get);
  if (!serviceAccount || allowed.length === 0) return null;
  const wanted = (requestedPackage ?? "").trim();
  const packageName = wanted && allowed.includes(wanted) ? wanted : allowed[0];
  return { serviceAccount, packageName };
}

const b64url = (bytes: Uint8Array): string => {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

export function buildJwtClaims(sa: ServiceAccount, nowSec: number): Record<string, unknown> {
  return {
    iss: sa.client_email,
    scope: ANDROID_PUBLISHER_SCOPE,
    aud: sa.token_uri,
    iat: nowSec,
    exp: nowSec + 3600,
  };
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** RS256-signed service-account assertion (WebCrypto, no dependencies). */
export async function signServiceAccountJwt(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const unsigned = `${b64urlJson({ alg: "RS256", typ: "JWT" })}.${b64urlJson(buildJwtClaims(sa, nowSec))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(new Uint8Array(sig))}`;
}

export async function getGoogleAccessToken(sa: ServiceAccount, fetchImpl: FetchLike = fetch): Promise<string> {
  const assertion = await signServiceAccountJwt(sa);
  const res = await fetchImpl(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
  });
  if (!res.ok) throw new Error(`Google auth failed: ${res.status}`);
  const j = (await res.json()) as { access_token?: string };
  if (!j.access_token) throw new Error("Google auth returned no access token");
  return j.access_token;
}

async function getJson(url: string, accessToken: string, fetchImpl: FetchLike): Promise<Record<string, unknown>> {
  const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("Google Play API error:", res.status, detail.slice(0, 300));
    throw new Error(`Google Play could not verify this purchase (${res.status})`);
  }
  return (await res.json()) as Record<string, unknown>;
}

export function subscriptionV2Url(pkg: string, token: string): string {
  return `${ANDROID_PUBLISHER_BASE}/${encodeURIComponent(pkg)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}`;
}

export function productPurchaseUrl(pkg: string, productId: string, token: string): string {
  return `${ANDROID_PUBLISHER_BASE}/${encodeURIComponent(pkg)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}`;
}

export type PlaySubscription = {
  productId: string | null;
  status: string;
  isActive: boolean;
  expiresAt: string | null;
  startAt: string | null;
  orderId: string | null;
  obfuscatedAccountId: string | null;
  acknowledged: boolean;
  isTest: boolean;
  autoRenewing: boolean | null;
  raw: Record<string, unknown>;
};

const ACTIVE_STATES = new Set([
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
  // Canceled = auto-renew off; still entitled until expiry.
  "SUBSCRIPTION_STATE_CANCELED",
]);

/** Map a SubscriptionPurchaseV2 resource to what iap_subscriptions stores. */
export function interpretSubscriptionV2(raw: Record<string, unknown>, now = Date.now()): PlaySubscription {
  const items = (raw.lineItems as Array<Record<string, unknown>> | undefined) ?? [];
  // The line item that runs the longest decides entitlement.
  let best: Record<string, unknown> | undefined;
  for (const li of items) {
    const t = Date.parse(String(li.expiryTime ?? ""));
    const bt = best ? Date.parse(String(best.expiryTime ?? "")) : -Infinity;
    if (!best || (Number.isFinite(t) && t > bt)) best = li;
  }
  const expiresMs = best ? Date.parse(String(best.expiryTime ?? "")) : NaN;
  const state = String(raw.subscriptionState ?? "SUBSCRIPTION_STATE_UNSPECIFIED");
  const notExpired = Number.isFinite(expiresMs) && expiresMs > now;
  const isActive = ACTIVE_STATES.has(state) && notExpired;
  const status = state === "SUBSCRIPTION_STATE_ACTIVE" || state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"
    ? (notExpired ? "active" : "expired")
    : state === "SUBSCRIPTION_STATE_CANCELED"
    ? (notExpired ? "canceled" : "expired")
    : state === "SUBSCRIPTION_STATE_ON_HOLD"
    ? "on_hold"
    : state === "SUBSCRIPTION_STATE_PAUSED"
    ? "paused"
    : state === "SUBSCRIPTION_STATE_EXPIRED"
    ? "expired"
    : state === "SUBSCRIPTION_STATE_PENDING"
    ? "pending"
    : "unknown";
  const ext = raw.externalAccountIdentifiers as { obfuscatedExternalAccountId?: string } | undefined;
  const autoRenew = (best?.autoRenewingPlan as { autoRenewEnabled?: boolean } | undefined)?.autoRenewEnabled;
  return {
    productId: typeof best?.productId === "string" ? best.productId : null,
    status,
    isActive,
    expiresAt: Number.isFinite(expiresMs) ? new Date(expiresMs).toISOString() : null,
    startAt: typeof raw.startTime === "string" ? raw.startTime : null,
    orderId: typeof raw.latestOrderId === "string" ? raw.latestOrderId : null,
    obfuscatedAccountId: ext?.obfuscatedExternalAccountId ?? null,
    acknowledged: raw.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
    isTest: raw.testPurchase != null,
    autoRenewing: typeof autoRenew === "boolean" ? autoRenew : null,
    raw,
  };
}

export type PlayProductPurchase = {
  purchased: boolean;
  orderId: string | null;
  obfuscatedAccountId: string | null;
  purchaseTimeMs: number | null;
  isTest: boolean;
  raw: Record<string, unknown>;
};

/** ProductPurchase (one-time / consumable). purchaseState 0 = purchased. */
export function interpretProductPurchase(raw: Record<string, unknown>): PlayProductPurchase {
  const t = Number(raw.purchaseTimeMillis);
  return {
    purchased: Number(raw.purchaseState) === 0,
    orderId: typeof raw.orderId === "string" ? raw.orderId : null,
    obfuscatedAccountId: typeof raw.obfuscatedExternalAccountId === "string" ? raw.obfuscatedExternalAccountId : null,
    purchaseTimeMs: Number.isFinite(t) ? t : null,
    isTest: Number(raw.purchaseType) === 0,
    raw,
  };
}

export async function verifyPlaySubscription(
  cfg: GooglePlayConfig,
  purchaseToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<PlaySubscription> {
  const token = await getGoogleAccessToken(cfg.serviceAccount, fetchImpl);
  return interpretSubscriptionV2(await getJson(subscriptionV2Url(cfg.packageName, purchaseToken), token, fetchImpl));
}

export async function verifyPlayProduct(
  cfg: GooglePlayConfig,
  productId: string,
  purchaseToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<PlayProductPurchase> {
  const token = await getGoogleAccessToken(cfg.serviceAccount, fetchImpl);
  return interpretProductPurchase(
    await getJson(productPurchaseUrl(cfg.packageName, productId, purchaseToken), token, fetchImpl),
  );
}
