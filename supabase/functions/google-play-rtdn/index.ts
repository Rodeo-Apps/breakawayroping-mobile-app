/**
 * google-play-rtdn Edge Function
 *
 * Receives Google Play Real-time Developer Notifications from a Pub/Sub push
 * subscription and keeps Android Premium status and credit packs in step with
 * Google without waiting for the app to re-sync purchases.
 *
 * OFF by default: answers 503 and does nothing until GOOGLE_PLAY_RTDN_AUDIENCE
 * and/or GOOGLE_PLAY_RTDN_TOKEN is set (see _shared/playRtdn.ts and
 * IAP_SETUP.md). Also needs GOOGLE_PLAY_SERVICE_ACCOUNT_JSON and
 * GOOGLE_PLAY_PACKAGE_NAME (same as iap-verify-client-purchase).
 *
 * Deploy with --no-verify-jwt: Pub/Sub cannot send a Supabase JWT; the request
 * is verified here instead (Google OIDC token and/or shared secret).
 *
 * Each Pub/Sub message is logged once in iap_events (store = 'google_play',
 * notification_uuid = 'google_play:<messageId>'). Redeliveries of a processed
 * message are acknowledged without doing anything. Answers:
 *   200  processed / ignored / unmatched / duplicate (Pub/Sub stops retrying)
 *   401/403  request not from our Pub/Sub subscription
 *   500/503  temporary problem (Pub/Sub retries with backoff)
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// @ts-ignore - Deno edge runtime import
import { createClient } from "npm:@supabase/supabase-js@2";
import { CREDIT_PACK_PRODUCTS } from "../_shared/entitlement.ts";
import { googlePlayConfigFromEnv, verifyPlayProduct, verifyPlaySubscription } from "../_shared/googlePlay.ts";
import {
  authorizeRtdnRequest,
  classifyNotification,
  decodePushBody,
  isPermanentPlayError,
  processNotification,
  rtdnAuthConfigFromEnv,
  type RtdnDeps,
} from "../_shared/playRtdn.ts";

declare const Deno: any;

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { success: false, error: "method_not_allowed" });

  const auth = await authorizeRtdnRequest(req, rtdnAuthConfigFromEnv((k) => Deno.env.get(k)));
  if (!auth.ok) {
    if (auth.status === 503) console.log("google-play-rtdn called but not enabled (no RTDN env set)");
    else console.warn("google-play-rtdn rejected request:", auth.reason);
    return json(auth.status, { success: false, error: auth.status === 503 ? "disabled" : "unauthorized" });
  }

  let decoded;
  try {
    decoded = decodePushBody(await req.json());
  } catch (e) {
    // Malformed forever; acknowledge so Pub/Sub does not retry it for a week.
    console.error("google-play-rtdn malformed push body:", errText(e));
    return json(200, { success: true, ignored: "malformed" });
  }

  // GOOGLE_PLAY_PACKAGE_NAME can list several apps; use the package the notice names.
  const playCfg = googlePlayConfigFromEnv((k) => Deno.env.get(k), decoded.notification?.packageName);
  if (!playCfg) {
    console.error("google-play-rtdn: GOOGLE_PLAY_SERVICE_ACCOUNT_JSON / GOOGLE_PLAY_PACKAGE_NAME not set");
    return json(503, { success: false, error: "google_play_not_configured" });
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  const eventKey = `google_play:${decoded.messageId}`;
  const notice = classifyNotification(decoded.notification);
  const orderId = notice.kind === "voided" ? notice.orderId : null;

  // ---- Log once / de-duplicate ----
  const { error: insertError } = await supabase.from("iap_events").insert({
    store: "google_play",
    notification_uuid: eventKey,
    event_type: notice.typeName,
    subtype: notice.kind,
    environment: null,
    transaction_id: orderId,
    payload: { ...decoded.notification, pubsub_publish_time: decoded.publishTime },
    received_at: new Date().toISOString(),
  });
  if (insertError) {
    if (insertError.code !== "23505") {
      console.error("google-play-rtdn event log insert failed:", insertError.message);
      return json(500, { success: false, error: "event_log_failed" });
    }
    const { data: prior } = await supabase
      .from("iap_events")
      .select("processed_at")
      .eq("notification_uuid", eventKey)
      .maybeSingle();
    if (prior?.processed_at) return json(200, { success: true, duplicate: true });
    // Logged earlier but not finished (a temporary error): process it again.
  }

  const finish = async (fields: Record<string, unknown>) => {
    const { error } = await supabase.from("iap_events").update(fields).eq("notification_uuid", eventKey);
    if (error) console.warn("google-play-rtdn event log update failed:", error.message);
  };

  const deps: RtdnDeps = {
    verifySubscription: (token) => verifyPlaySubscription(playCfg, token),
    verifyProduct: (productId, token) => verifyPlayProduct(playCfg, productId, token),
    findSubscription: async ({ purchaseTokens, originalTransactionId }) => {
      const cols = "id, user_id, original_transaction_id, latest_transaction_id, product_id";
      for (const token of purchaseTokens) {
        const { data, error } = await supabase
          .from("iap_subscriptions")
          .select(cols)
          .eq("store", "google_play")
          .eq("purchase_token", token)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw new Error(`subscription lookup failed: ${error.message}`);
        if (data) return data;
      }
      if (originalTransactionId) {
        const { data, error } = await supabase
          .from("iap_subscriptions")
          .select(cols)
          .eq("store", "google_play")
          .eq("original_transaction_id", originalTransactionId)
          .maybeSingle();
        if (error) throw new Error(`subscription lookup failed: ${error.message}`);
        if (data) return data;
      }
      return null;
    },
    updateSubscription: async (id, fields) => {
      const { error } = await supabase.from("iap_subscriptions").update(fields).eq("id", id);
      if (error) throw new Error(`subscription update failed: ${error.message}`);
    },
    upsertTransaction: async (row) => {
      const { error } = await supabase.from("iap_transactions").upsert(row, { onConflict: "transaction_id" });
      if (error) throw new Error(`transaction upsert failed: ${error.message}`);
    },
    syncPremium: async (userId) => {
      const { error } = await supabase.rpc("sync_profile_premium_from_iap", { p_user_id: userId });
      if (error) throw new Error(`premium sync failed: ${error.message}`);
    },
    findPackTransaction: async ({ orderId, purchaseToken }) => {
      const cols = "user_id, product_id, transaction_id";
      if (orderId) {
        const { data, error } = await supabase
          .from("iap_transactions")
          .select(cols)
          .eq("store", "google_play")
          .eq("transaction_id", orderId)
          .maybeSingle();
        if (error) throw new Error(`transaction lookup failed: ${error.message}`);
        if (data) return data;
      }
      if (purchaseToken) {
        const { data, error } = await supabase
          .from("iap_transactions")
          .select(cols)
          .eq("store", "google_play")
          .eq("purchase_token", purchaseToken)
          .limit(1)
          .maybeSingle();
        if (error) throw new Error(`transaction lookup failed: ${error.message}`);
        if (data) return data;
      }
      return null;
    },
    markTransactionRevoked: async (transactionId, iso) => {
      const { error } = await supabase
        .from("iap_transactions")
        .update({ revocation_date: iso })
        .eq("transaction_id", transactionId);
      if (error) throw new Error(`transaction revoke update failed: ${error.message}`);
    },
    revokeCredits: async (sourceReference, reason, metadata) => {
      const { data, error } = await supabase.rpc("revoke_analysis_credits", {
        p_source_reference: sourceReference,
        p_reason: reason,
        p_metadata: metadata,
      });
      // Missing function = migration 126 not applied yet: temporary, retry later.
      if (error) throw new Error(`credit revoke failed: ${error.message}`);
      const r = (data ?? {}) as { revoked?: boolean; reason?: string; credits_revoked?: number };
      return { revoked: Boolean(r.revoked), reason: String(r.reason ?? "unknown"), credits_revoked: Number(r.credits_revoked ?? 0) };
    },
    isCreditPack: (productId) => Object.prototype.hasOwnProperty.call(CREDIT_PACK_PRODUCTS, productId),
  };

  try {
    const outcome = await processNotification(decoded.notification, playCfg.packageName, deps);
    console.log("google-play-rtdn", decoded.messageId, notice.typeName, outcome.result, outcome.detail);
    await finish({
      processed_at: new Date().toISOString(),
      processing_error: outcome.result === "processed" ? null : `${outcome.result}: ${outcome.detail}`.slice(0, 500),
      original_transaction_id: outcome.originalTransactionId ?? null,
      transaction_id: outcome.transactionId ?? orderId,
    });
    return json(200, { success: true, result: outcome.result });
  } catch (e) {
    if (isPermanentPlayError(e)) {
      // Google says the purchase does not exist (old/invalid token): never retry.
      console.warn("google-play-rtdn permanent Google error:", decoded.messageId, errText(e));
      await finish({ processed_at: new Date().toISOString(), processing_error: `permanent: ${errText(e)}` });
      return json(200, { success: true, result: "ignored" });
    }
    console.error("google-play-rtdn processing failed (will retry):", decoded.messageId, errText(e));
    await finish({ processed_at: null, processing_error: errText(e) });
    return json(500, { success: false, error: "processing_failed" });
  }
});
