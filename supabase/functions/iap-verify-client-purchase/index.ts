import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// @ts-ignore - Deno edge runtime import
import { createClient } from "npm:@supabase/supabase-js@2";
import { CREDIT_PACK_PRODUCTS } from "../_shared/entitlement.ts";
import {
  allowedPackageNames,
  googlePlayConfigFromEnv,
  verifyPlayProduct,
  verifyPlaySubscription,
} from "../_shared/googlePlay.ts";

declare const Deno: any;

interface JsonObject {
  [key: string]: unknown;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const createServiceRoleClient = () => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return createClient(supabaseUrl, serviceRoleKey);
};

const base64UrlToBase64 = (value: string): string => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return normalized + padding;
};

const decodeJwsPayloadUnsafe = <T extends JsonObject>(jws: string): T => {
  const parts = jws.split(".");
  if (parts.length < 2) {
    throw new Error("Invalid JWS token");
  }
  const json = atob(base64UrlToBase64(parts[1]));
  return JSON.parse(json) as T;
};

const base64UrlEncode = (input: string | Uint8Array): string => {
  const raw = typeof input === "string" ? btoa(input) : btoa(String.fromCharCode(...input));
  return raw.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const derLength = (bytes: Uint8Array, offset: number): { length: number; bytesUsed: number } => {
  const first = bytes[offset];
  if ((first & 0x80) === 0) {
    return { length: first, bytesUsed: 1 };
  }
  const count = first & 0x7f;
  let length = 0;
  for (let i = 0; i < count; i += 1) {
    length = (length << 8) | bytes[offset + 1 + i];
  }
  return { length, bytesUsed: 1 + count };
};

const derEcdsaToJose = (derSignature: Uint8Array, partLength = 32): string => {
  if (derSignature[0] !== 0x30) {
    throw new Error("Invalid DER signature format");
  }
  const seqLength = derLength(derSignature, 1);
  let offset = 1 + seqLength.bytesUsed;

  if (derSignature[offset] !== 0x02) {
    throw new Error("Invalid DER signature (R marker)");
  }
  const rLen = derLength(derSignature, offset + 1);
  const rStart = offset + 1 + rLen.bytesUsed;
  const r = derSignature.slice(rStart, rStart + rLen.length);
  offset = rStart + rLen.length;

  if (derSignature[offset] !== 0x02) {
    throw new Error("Invalid DER signature (S marker)");
  }
  const sLen = derLength(derSignature, offset + 1);
  const sStart = offset + 1 + sLen.bytesUsed;
  const s = derSignature.slice(sStart, sStart + sLen.length);

  const normalizePart = (part: Uint8Array): Uint8Array => {
    let normalized = part;
    while (normalized.length > 0 && normalized[0] === 0x00) {
      normalized = normalized.slice(1);
    }
    if (normalized.length > partLength) {
      throw new Error("Invalid ECDSA signature part length");
    }
    const padded = new Uint8Array(partLength);
    padded.set(normalized, partLength - normalized.length);
    return padded;
  };

  const jose = new Uint8Array(partLength * 2);
  jose.set(normalizePart(r), 0);
  jose.set(normalizePart(s), partLength);
  return base64UrlEncode(jose);
};

const pemToArrayBuffer = (pem: string): ArrayBuffer => {
  const cleaned = pem
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s+/g, "");
  const binaryString = atob(cleaned);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
};

const createAppleApiJwt = async (): Promise<string> => {
  const issuerId = Deno.env.get("APPLE_ISSUER_ID");
  const keyId = Deno.env.get("APPLE_KEY_ID");
  const privateKeyRaw = Deno.env.get("APPLE_PRIVATE_KEY");

  if (!issuerId || !keyId || !privateKeyRaw) {
    throw new Error("Missing APPLE_ISSUER_ID, APPLE_KEY_ID, or APPLE_PRIVATE_KEY");
  }

  const privateKeyPem = privateKeyRaw.replace(/\\n/g, "\n");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: keyId, typ: "JWT" };
  const payload = {
    iss: issuerId,
    iat: now,
    exp: now + 300,
    aud: "appstoreconnect-v1",
  };

  const unsigned = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${derEcdsaToJose(new Uint8Array(signature))}`;
};

type AppleEnvironment = "Production" | "Sandbox";

interface AppleTransactionPayload extends JsonObject {
  transactionId?: string;
  originalTransactionId?: string;
  productId?: string;
  bundleId?: string;
  environment?: string;
  purchaseDate?: number;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  inAppOwnershipType?: string;
  offerType?: string;
}

const getAppleApiBase = (environment: AppleEnvironment): string =>
  environment === "Sandbox"
    ? "https://api.storekit-sandbox.itunes.apple.com"
    : "https://api.storekit.itunes.apple.com";

const fetchAppleTransaction = async (
  transactionId: string,
  environmentHint?: string | null,
): Promise<{
  environment: AppleEnvironment;
  signedTransactionInfo: string;
  payload: AppleTransactionPayload;
}> => {
  const first: AppleEnvironment = environmentHint?.toLowerCase().includes("sandbox")
    ? "Sandbox"
    : "Production";
  const fallbacks: AppleEnvironment[] = first === "Production"
    ? ["Production", "Sandbox"]
    : ["Sandbox", "Production"];
  const token = await createAppleApiJwt();

  let lastError = "";
  for (const environment of fallbacks) {
    const response = await fetch(
      `${getAppleApiBase(environment)}/inApps/v1/transactions/${transactionId}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (!response.ok) {
      lastError = `${environment}: ${response.status}`;
      continue;
    }

    const body = await response.json();
    const signedTransactionInfo = body?.signedTransactionInfo as string | undefined;
    if (!signedTransactionInfo) {
      throw new Error("Apple transaction response missing signedTransactionInfo");
    }

    const payload = decodeJwsPayloadUnsafe<AppleTransactionPayload>(signedTransactionInfo);
    return { environment, signedTransactionInfo, payload };
  }

  throw new Error(`Unable to fetch transaction from Apple (${lastError || "no response"})`);
};

const toIsoOrNull = (value?: number | null): string | null => {
  if (!value || Number.isNaN(value)) {
    return null;
  }
  return new Date(value).toISOString();
};

const parseUuidOrNull = (value?: string | null): string | null => {
  if (!value) return null;
  const normalized = value.trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    normalized,
  );
  return isUuid ? normalized : null;
};

const isLikelyActive = (payload: AppleTransactionPayload): boolean => {
  if (payload.revocationDate) {
    return false;
  }
  if (!payload.expiresDate) {
    return true;
  }
  return payload.expiresDate > Date.now();
};

interface VerifyPurchaseBody {
  purchaseToken?: string | null;
  transactionId?: string | null;
  productId?: string | null;
  environment?: string | null;
  /** "android" routes to Google Play verification. Missing/other = Apple (today's behavior). */
  platform?: string | null;
  /** Android application id of the calling app (must be in GOOGLE_PLAY_PACKAGE_NAME). */
  packageName?: string | null;
}

const jsonResponse = (status: number, body: JsonObject): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const isCreditPack = (productId?: string | null): productId is string =>
  !!productId && Object.prototype.hasOwnProperty.call(CREDIT_PACK_PRODUCTS, productId);

class PremiumRequiredError extends Error {}

/**
 * Grants a consumable analysis-credit pack into the suite-wide pool.
 * Packs are Premium-only: grant_suite_pack_credits (migration 2001) refuses
 * them for free users. Idempotent per store reference.
 */
const grantPackCredits = async (
  supabase: any,
  userId: string,
  productId: string,
  sourceReference: string,
  _metadata: JsonObject,
): Promise<JsonObject> => {
  const { data, error } = await supabase.rpc("grant_suite_pack_credits", {
    p_user_id: userId,
    p_product_id: productId,
    p_source_reference: sourceReference,
    p_app_key: "breakaway_roping",
  });
  if (error) {
    throw new Error(`Failed to grant analysis credits: ${error.message}`);
  }
  const result = (data ?? {}) as JsonObject;
  if (result.reason === "premium_required") {
    throw new PremiumRequiredError("Analysis packs are for Premium members.");
  }
  return result;
};

const packResponse = (productId: string, grant: JsonObject): Response =>
  jsonResponse(200, {
    success: true,
    kind: "credit_pack",
    product_id: productId,
    granted: grant.granted === true,
    already_granted: grant.granted === false && !grant.reason,
    credits: grant.credits ?? CREDIT_PACK_PRODUCTS[productId],
    balance: grant,
  });

/** "GPA.1234-5678-9012-34567..2" (2nd renewal) -> "GPA.1234-5678-9012-34567". */
const basePlayOrderId = (orderId: string | null): string | null =>
  orderId ? orderId.replace(/\.\.\d+$/, "") : null;

const getAllowedPlaySkus = (): string[] =>
  String(Deno.env.get("GOOGLE_PLAY_ALLOWED_SUBSCRIPTION_SKUS") ?? "")
    .split(",")
    .map((sku: string) => sku.trim())
    .filter(Boolean);

/**
 * Google Play: verify the purchase token with the Android Publisher API, then
 * record it exactly like the Apple path does. Without GOOGLE_PLAY_* env the
 * server grants nothing and answers 501 google_play_not_configured.
 */
const handleAndroid = async (supabase: any, userId: string, body: VerifyPurchaseBody): Promise<Response> => {
  const requestedPackage = body.packageName?.trim() || null;
  const allowedPackages = allowedPackageNames((k) => Deno.env.get(k));
  if (requestedPackage && allowedPackages.length > 0 && !allowedPackages.includes(requestedPackage)) {
    throw new Error("Unknown app package");
  }
  const cfg = googlePlayConfigFromEnv((k) => Deno.env.get(k), requestedPackage);
  if (!cfg) {
    return jsonResponse(501, {
      success: false,
      code: "google_play_not_configured",
      error: "Google Play verification is not configured on the server yet.",
    });
  }
  const purchaseToken = body.purchaseToken?.trim();
  const productId = body.productId?.trim();
  if (!purchaseToken || !productId) {
    throw new Error("Missing purchase token or product id");
  }

  if (isCreditPack(productId)) {
    const p = await verifyPlayProduct(cfg, productId, purchaseToken);
    if (!p.purchased) throw new Error("Google Play purchase is not completed");
    if (p.obfuscatedAccountId && p.obfuscatedAccountId !== userId) {
      throw new Error("Purchase belongs to a different user account");
    }
    const transactionId = p.orderId ?? `gp_token:${purchaseToken}`;
    const environment = p.isTest ? "Sandbox" : "Production";
    const { error: txError } = await supabase.from("iap_transactions").upsert(
      {
        user_id: userId,
        platform: "android",
        store: "google_play",
        product_id: productId,
        transaction_id: transactionId,
        original_transaction_id: transactionId,
        purchase_token: purchaseToken,
        purchase_date: toIsoOrNull(p.purchaseTimeMs),
        environment,
        raw_payload: p.raw,
      },
      { onConflict: "transaction_id" },
    );
    if (txError) throw new Error(`Failed to upsert transaction: ${txError.message}`);
    const grant = await grantPackCredits(supabase, userId, productId, `google_play:${transactionId}`, {
      platform: "android",
      environment,
    });
    return packResponse(productId, grant);
  }

  const allowed = getAllowedPlaySkus();
  if (allowed.length > 0 && !allowed.includes(productId)) {
    throw new Error("Product is not part of premium catalog");
  }
  const sub = await verifyPlaySubscription(cfg, purchaseToken);
  if (sub.productId && sub.productId !== productId && (allowed.length === 0 || !allowed.includes(sub.productId))) {
    throw new Error("Product mismatch");
  }
  if (sub.obfuscatedAccountId && sub.obfuscatedAccountId !== userId) {
    throw new Error("Purchase belongs to a different user account");
  }
  const originalTransactionId = basePlayOrderId(sub.orderId) ?? `gp_token:${purchaseToken}`;
  const latestTransactionId = sub.orderId ?? originalTransactionId;

  // Never let one Play purchase unlock Premium on a second account.
  const { data: existing } = await supabase
    .from("iap_subscriptions")
    .select("user_id")
    .eq("original_transaction_id", originalTransactionId)
    .maybeSingle();
  if (existing?.user_id && existing.user_id !== userId) {
    throw new Error("Purchase belongs to a different user account");
  }

  const environment = sub.isTest ? "Sandbox" : "Production";
  const { data: subscription, error: subscriptionError } = await supabase
    .from("iap_subscriptions")
    .upsert(
      {
        user_id: userId,
        platform: "android",
        store: "google_play",
        product_id: sub.productId ?? productId,
        original_transaction_id: originalTransactionId,
        latest_transaction_id: latestTransactionId,
        purchase_token: purchaseToken,
        app_account_token: parseUuidOrNull(sub.obfuscatedAccountId),
        status: sub.status,
        is_active: sub.isActive,
        auto_renew_status: sub.autoRenewing,
        purchase_date: sub.startAt,
        expires_at: sub.expiresAt,
        environment,
        raw_latest_transaction: sub.raw,
        last_notification_type: "CLIENT_VERIFY",
        last_notification_subtype: null,
      },
      { onConflict: "original_transaction_id" },
    )
    .select("id, product_id, status, is_active, expires_at, original_transaction_id, latest_transaction_id")
    .single();
  if (subscriptionError || !subscription) {
    throw new Error(`Failed to upsert subscription: ${subscriptionError?.message ?? "unknown"}`);
  }

  const { error: txError } = await supabase.from("iap_transactions").upsert(
    {
      user_id: userId,
      subscription_id: subscription.id,
      platform: "android",
      store: "google_play",
      product_id: sub.productId ?? productId,
      transaction_id: latestTransactionId,
      original_transaction_id: originalTransactionId,
      purchase_token: purchaseToken,
      purchase_date: sub.startAt,
      expires_date: sub.expiresAt,
      environment,
      raw_payload: sub.raw,
    },
    { onConflict: "transaction_id" },
  );
  if (txError) throw new Error(`Failed to upsert transaction: ${txError.message}`);

  const { data: profileSync, error: profileSyncError } = await supabase.rpc("sync_profile_premium_from_iap", {
    p_user_id: userId,
  });
  if (profileSyncError) throw new Error(`Failed to sync premium profile: ${profileSyncError.message}`);
  const synced = Array.isArray(profileSync) ? profileSync[0] : profileSync;

  return jsonResponse(200, {
    success: true,
    kind: "subscription",
    is_premium: synced?.is_premium ?? subscription.is_active,
    premium_expires_at: synced?.premium_expires_at ?? subscription.expires_at ?? null,
    subscription: {
      original_transaction_id: subscription.original_transaction_id,
      latest_transaction_id: subscription.latest_transaction_id,
      product_id: subscription.product_id,
      status: subscription.status,
      is_active: subscription.is_active,
      expires_at: subscription.expires_at,
    },
  });
};

const getAllowedSkus = (): string[] =>
  (String(Deno.env.get("APPLE_ALLOWED_SUBSCRIPTION_SKUS") ?? ""))
    .split(",")
    .map((sku: string) => sku.trim())
    .filter(Boolean);

const computeStatus = (tx: AppleTransactionPayload): string => {
  if (tx.revocationDate) return "revoked";
  if (!tx.expiresDate) return "active";
  if (tx.expiresDate <= Date.now()) return "expired";
  return "active";
};

const extractTransactionId = (body: VerifyPurchaseBody): string | null => {
  if (body.transactionId) {
    return body.transactionId;
  }
  if (!body.purchaseToken) {
    return null;
  }
  const decoded = decodeJwsPayloadUnsafe<AppleTransactionPayload>(body.purchaseToken);
  return decoded.transactionId ?? null;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ success: false, error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = createServiceRoleClient();
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new Error("Missing authorization header");
    }

    const jwt = authHeader.replace("Bearer ", "");
    const { data: authData, error: authError } = await supabase.auth.getUser(jwt);
    if (authError || !authData.user) {
      throw new Error("Unauthorized");
    }
    const userId = authData.user.id;

    const body = (await req.json()) as VerifyPurchaseBody;
    if (String(body.platform ?? "").toLowerCase() === "android") {
      return await handleAndroid(supabase, userId, body);
    }

    const transactionId = extractTransactionId(body);
    if (!transactionId) {
      throw new Error("Missing transaction identifier");
    }

    const apple = await fetchAppleTransaction(transactionId, body.environment ?? null);
    const tx = apple.payload;

    // APPLE_BUNDLE_ID may be a comma-separated list (one bundle id per Rodeoapps.pro app).
    const allowedBundleIds = String(Deno.env.get("APPLE_BUNDLE_ID") ?? "")
      .split(",")
      .map((b) => b.trim())
      .filter(Boolean);
    if (allowedBundleIds.length > 0 && tx.bundleId && !allowedBundleIds.includes(tx.bundleId)) {
      throw new Error("Bundle ID mismatch");
    }

    const appAccountToken = parseUuidOrNull(tx.appAccountToken);
    if (appAccountToken && appAccountToken !== userId) {
      throw new Error("Purchase belongs to a different user account");
    }

    // Consumable analysis-credit packs never touch iap_subscriptions/Premium.
    if (isCreditPack(tx.productId)) {
      if (tx.revocationDate) throw new Error("This purchase was refunded");
      if (!tx.transactionId) throw new Error("Apple payload missing required fields");
      const environment = tx.environment ?? apple.environment;
      const { error: packTxError } = await supabase.from("iap_transactions").upsert(
        {
          user_id: userId,
          platform: "ios",
          store: "app_store",
          product_id: tx.productId,
          transaction_id: tx.transactionId,
          original_transaction_id: tx.originalTransactionId ?? tx.transactionId,
          purchase_token: body.purchaseToken ?? apple.signedTransactionInfo,
          purchase_date: toIsoOrNull(tx.purchaseDate),
          environment,
          raw_signed_transaction: apple.signedTransactionInfo,
          raw_payload: tx,
        },
        { onConflict: "transaction_id" },
      );
      if (packTxError) throw new Error(`Failed to upsert transaction: ${packTxError.message}`);
      const grant = await grantPackCredits(supabase, userId, tx.productId, `app_store:${tx.transactionId}`, {
        platform: "ios",
        environment,
      });
      return packResponse(tx.productId, grant);
    }

    const allowedSkus = getAllowedSkus();
    if (allowedSkus.length > 0 && tx.productId && !allowedSkus.includes(tx.productId)) {
      throw new Error("Product is not part of premium catalog");
    }

    const originalTransactionId = tx.originalTransactionId ?? tx.transactionId;
    if (!originalTransactionId || !tx.transactionId || !tx.productId) {
      throw new Error("Apple payload missing required fields");
    }

    const status = computeStatus(tx);
    const isActive = isLikelyActive(tx);

    const { data: subscription, error: subscriptionError } = await supabase
      .from("iap_subscriptions")
      .upsert(
        {
          user_id: userId,
          platform: "ios",
          store: "app_store",
          product_id: tx.productId,
          original_transaction_id: originalTransactionId,
          latest_transaction_id: tx.transactionId,
          purchase_token: body.purchaseToken ?? apple.signedTransactionInfo,
          app_account_token: appAccountToken,
          status,
          is_active: isActive,
          purchase_date: toIsoOrNull(tx.purchaseDate),
          expires_at: toIsoOrNull(tx.expiresDate),
          revoked_at: toIsoOrNull(tx.revocationDate),
          environment: tx.environment ?? apple.environment,
          raw_latest_transaction: tx,
          last_notification_type: "CLIENT_VERIFY",
          last_notification_subtype: null,
        },
        { onConflict: "original_transaction_id" },
      )
      .select("id, product_id, status, is_active, expires_at, original_transaction_id, latest_transaction_id")
      .single();

    if (subscriptionError || !subscription) {
      throw new Error(`Failed to upsert subscription: ${subscriptionError?.message ?? "unknown"}`);
    }

    const { error: txError } = await supabase
      .from("iap_transactions")
      .upsert(
        {
          user_id: userId,
          subscription_id: subscription.id,
          platform: "ios",
          store: "app_store",
          product_id: tx.productId,
          transaction_id: tx.transactionId,
          original_transaction_id: originalTransactionId,
          purchase_token: body.purchaseToken ?? apple.signedTransactionInfo,
          purchase_date: toIsoOrNull(tx.purchaseDate),
          expires_date: toIsoOrNull(tx.expiresDate),
          revocation_date: toIsoOrNull(tx.revocationDate),
          is_trial: Number(tx.offerType) === 1, // 1 = Apple introductory offer (free trial)
          offer_type: typeof tx.offerType === "number" ? String(tx.offerType) : null,
          environment: tx.environment ?? apple.environment,
          raw_signed_transaction: apple.signedTransactionInfo,
          raw_payload: tx,
        },
        { onConflict: "transaction_id" },
      );

    if (txError) {
      throw new Error(`Failed to upsert transaction: ${txError.message}`);
    }

    const { data: profileSync, error: profileSyncError } = await supabase.rpc(
      "sync_profile_premium_from_iap",
      { p_user_id: userId },
    );
    if (profileSyncError) {
      throw new Error(`Failed to sync premium profile: ${profileSyncError.message}`);
    }

    const synced = Array.isArray(profileSync) ? profileSync[0] : profileSync;

    return new Response(
      JSON.stringify({
        success: true,
        is_premium: synced?.is_premium ?? subscription.is_active,
        premium_expires_at: synced?.premium_expires_at ?? subscription.expires_at ?? null,
        subscription: {
          original_transaction_id: subscription.original_transaction_id,
          latest_transaction_id: subscription.latest_transaction_id,
          product_id: subscription.product_id,
          status: subscription.status,
          is_active: subscription.is_active,
          expires_at: subscription.expires_at,
        },
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    if (error instanceof PremiumRequiredError) {
      return jsonResponse(403, { success: false, code: "premium_required", error: error.message });
    }
    console.error("iap-verify-client-purchase error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
