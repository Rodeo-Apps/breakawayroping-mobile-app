import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  fetchProducts,
  finishTransaction,
  getActiveSubscriptions,
  getAvailablePurchases,
  initConnection,
  requestPurchase,
  restorePurchases,
  type ActiveSubscription,
  type Product,
  type ProductSubscription,
  type Purchase,
  type PurchaseIOS,
  type RequestPurchaseProps,
} from 'react-native-iap';
import { supabase } from '../lib/supabase';

const parseSkuList = (value?: string): string[] =>
  (value ?? '')
    .split(',')
    .map((sku) => sku.trim())
    .filter(Boolean);

const envSkuList = parseSkuList(process.env.EXPO_PUBLIC_IAP_SUBSCRIPTION_SKUS);
const fallbackSkuList = [
  process.env.EXPO_PUBLIC_IAP_MONTHLY_SKU,
  process.env.EXPO_PUBLIC_IAP_YEARLY_SKU,
]
  .map((sku) => sku?.trim())
  .filter((sku): sku is string => Boolean(sku));

export const PREMIUM_SUBSCRIPTION_SKUS =
  envSkuList.length > 0
    ? envSkuList
    : fallbackSkuList.length > 0
      ? fallbackSkuList
      : ['ra_suite_premium_monthly', 'ra_suite_premium_yearly'];

/**
 * Consumable analysis-credit packs ($0.99 / 1, $3.99 / 5, $6.99 / 10).
 * Store product ids must match analysis_credit_products (migration 2001).
 * Packs are Premium-only: the server refuses them for free users.
 */
const envPackSkus = parseSkuList(process.env.EXPO_PUBLIC_IAP_CREDIT_PACK_SKUS);
export const CREDIT_PACK_SKUS =
  envPackSkus.length > 0 ? envPackSkus : ['ra_suite_credits_1', 'ra_suite_credits_5', 'ra_suite_credits_10'];

export const isCreditPackProduct = (productId: string): boolean => CREDIT_PACK_SKUS.includes(productId);

export interface PurchaseHistoryEntry {
  productId: string;
  transactionDate: number;
  transactionId?: string;
  platform?: string;
}

export interface BackendIapVerificationResult {
  success: boolean;
  kind?: 'subscription' | 'credit_pack';
  granted?: boolean;
  already_granted?: boolean;
  credits?: number;
  code?: string;
  is_premium?: boolean;
  premium_expires_at?: string | null;
  subscription?: {
    original_transaction_id?: string;
    latest_transaction_id?: string;
    product_id?: string;
    status?: string;
    is_active?: boolean;
    expires_at?: string | null;
  };
  error?: string;
}

export interface BackendSubscriptionSnapshot {
  id: string;
  product_id: string;
  status: string;
  is_active: boolean;
  expires_at: string | null;
  auto_renew_status?: boolean | null;
  canceled_at?: string | null;
  revoked_at?: string | null;
  updated_at: string;
}

interface EdgeFunctionErrorResponse {
  success?: boolean;
  error?: string;
  code?: string;
}

/** Thrown when the server has no Google Play credentials yet (HTTP 501). */
export class GooglePlayNotConfiguredError extends Error {
  readonly code = 'google_play_not_configured';
}

const isPremiumSku = (productId: string): boolean =>
  !isCreditPackProduct(productId) &&
  (PREMIUM_SUBSCRIPTION_SKUS.length === 0 || PREMIUM_SUBSCRIPTION_SKUS.includes(productId));

export const isPremiumSubscriptionProduct = (productId: string): boolean =>
  isPremiumSku(productId);

const toIsoDateOrNull = (timestampMs?: number | null): string | null =>
  timestampMs ? new Date(timestampMs).toISOString() : null;

const pickLatestActiveSubscription = (
  subscriptions: ActiveSubscription[],
): ActiveSubscription | null => {
  if (subscriptions.length === 0) {
    return null;
  }

  return [...subscriptions].sort((a, b) => b.transactionDate - a.transactionDate)[0] ?? null;
};

const getSubscriptionRequestPayload = (sku: string, appAccountToken?: string): RequestPurchaseProps => {
  if (Platform.OS === 'ios') {
    return {
      type: 'subs',
      request: {
        apple: { sku, appAccountToken: appAccountToken ?? undefined },
        ios: { sku, appAccountToken: appAccountToken ?? undefined },
      },
    };
  }

  return {
    type: 'subs',
    request: {
      google: { skus: [sku], obfuscatedAccountId: appAccountToken ?? undefined },
      android: { skus: [sku], obfuscatedAccountId: appAccountToken ?? undefined },
    },
  };
};

export const hasIapSkuConfiguration = (): boolean => PREMIUM_SUBSCRIPTION_SKUS.length > 0;

/** Monthly Premium SKU used for Google Play NFR redeem (custom codes are in-app only). */
export const getPremiumMonthlySku = (): string | null => {
  const fromEnv = process.env.EXPO_PUBLIC_IAP_MONTHLY_SKU?.trim();
  if (fromEnv) {
    return fromEnv;
  }

  const monthly = PREMIUM_SUBSCRIPTION_SKUS.find((sku) =>
    sku.toLowerCase().includes('monthly'),
  );
  return monthly ?? PREMIUM_SUBSCRIPTION_SKUS[0] ?? null;
};

export const connectIap = async (): Promise<void> => {
  await initConnection();
};

export const fetchSubscriptionProducts = async (): Promise<ProductSubscription[]> => {
  if (!hasIapSkuConfiguration()) {
    return [];
  }

  await connectIap();
  const products = (await fetchProducts({ skus: PREMIUM_SUBSCRIPTION_SKUS, type: 'subs' })) ?? [];
  return products.filter((item): item is ProductSubscription => item.type === 'subs');
};

export const purchaseSubscription = async (sku: string, appAccountToken?: string): Promise<void> => {
  await connectIap();
  await requestPurchase(getSubscriptionRequestPayload(sku, appAccountToken));
};

export const completeSubscriptionTransaction = async (purchase: Purchase): Promise<void> => {
  await finishTransaction({ purchase, isConsumable: false });
};

export const fetchCreditPackProducts = async (): Promise<Product[]> => {
  if (CREDIT_PACK_SKUS.length === 0) {
    return [];
  }
  await connectIap();
  const products = (await fetchProducts({ skus: CREDIT_PACK_SKUS, type: 'in-app' })) ?? [];
  return (products as Product[]).filter((item) => item.type === 'in-app');
};

export const purchaseCreditPack = async (sku: string, appAccountToken?: string): Promise<void> => {
  await connectIap();
  await requestPurchase({
    type: 'in-app',
    request:
      Platform.OS === 'ios'
        ? {
            apple: { sku, appAccountToken: appAccountToken ?? undefined },
            ios: { sku, appAccountToken: appAccountToken ?? undefined },
          }
        : {
            google: { skus: [sku], obfuscatedAccountId: appAccountToken ?? undefined },
            android: { skus: [sku], obfuscatedAccountId: appAccountToken ?? undefined },
          },
  });
};

export const restoreUserPurchases = async (): Promise<void> => {
  await connectIap();
  await restorePurchases();
};

export const getSubscriptionPurchaseHistory = async (): Promise<PurchaseHistoryEntry[]> => {
  await connectIap();
  const purchases = await getAvailablePurchases({
    alsoPublishToEventListenerIOS: false,
    onlyIncludeActiveItemsIOS: false,
  });

  return purchases
    .filter((purchase) => isPremiumSku(purchase.productId))
    .map((purchase) => ({
      productId: purchase.productId,
      transactionDate: purchase.transactionDate,
      transactionId: purchase.transactionId ?? undefined,
      platform: purchase.platform,
    }))
    .sort((a, b) => b.transactionDate - a.transactionDate);
};

export const verifyPurchaseWithBackend = async (params: {
  purchaseToken?: string | null;
  transactionId?: string | null;
  productId: string;
  environment?: string | null;
  platform?: 'ios' | 'android';
}): Promise<BackendIapVerificationResult> => {
  // Local StoreKit testing in Xcode does not produce App Store Server API-verifiable transactions.
  if ((params.environment ?? '').toLowerCase() === 'xcode') {
    return { success: true };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (!session) {
    throw new Error('Not authenticated');
  }

  const functionUrl = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/iap-verify-client-purchase`;
  const response = await fetch(functionUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
    },
    body: JSON.stringify({
      purchaseToken: params.purchaseToken ?? null,
      transactionId: params.transactionId ?? null,
      productId: params.productId,
      environment: params.environment ?? null,
      platform: params.platform ?? (Platform.OS === 'android' ? 'android' : 'ios'),
      // Shared verifier serves every Rodeoapps.pro app; tell it which Android app this is.
      packageName: Platform.OS === 'android' ? Constants.expoConfig?.android?.package ?? null : null,
    }),
  });

  const raw = await response.text();
  let parsed: BackendIapVerificationResult | EdgeFunctionErrorResponse | null = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    if (response.status === 501 && parsed && 'code' in parsed && parsed.code === 'google_play_not_configured') {
      throw new GooglePlayNotConfiguredError(parsed.error ?? 'Google Play verification is not configured');
    }
    const message =
      (parsed && 'error' in parsed && parsed.error) ||
      raw ||
      `Backend verification failed (${response.status})`;
    throw new Error(message);
  }

  const data = parsed as BackendIapVerificationResult | null;
  if (!data?.success) {
    throw new Error(data?.error ?? 'Purchase verification was rejected');
  }

  return data;
};

export const syncKnownPurchasesWithBackend = async (): Promise<BackendIapVerificationResult[]> => {
  await connectIap();
  const purchases = await getAvailablePurchases({
    alsoPublishToEventListenerIOS: false,
    onlyIncludeActiveItemsIOS: false,
  });

  const verifications: BackendIapVerificationResult[] = [];

  for (const purchase of purchases) {
    const isPack = isCreditPackProduct(purchase.productId);
    if (!isPack && !isPremiumSku(purchase.productId)) {
      continue;
    }

    try {
      const environment =
        purchase.platform === 'ios' && 'environmentIOS' in purchase
          ? (purchase as PurchaseIOS).environmentIOS ?? null
          : null;
      if ((environment ?? '').toLowerCase() === 'xcode') {
        continue;
      }

      const result = await verifyPurchaseWithBackend({
        purchaseToken: purchase.purchaseToken,
        transactionId: purchase.transactionId ?? null,
        productId: purchase.productId,
        environment,
        platform: purchase.platform === 'android' ? 'android' : 'ios',
      });
      if (isPack) {
        // A pack that was paid for but never finished: credit it (idempotent) and consume it.
        await finishTransaction({ purchase, isConsumable: true });
        notifyCreditsChanged();
        continue;
      }
      verifications.push(result);
    } catch (error) {
      if (error instanceof GooglePlayNotConfiguredError) {
        throw error;
      }
      console.warn('Skipping failed backend purchase sync for transaction:', {
        productId: purchase.productId,
        transactionId: purchase.transactionId ?? null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return verifications;
};

/**
 * After login / restore: send every store receipt to the server, which owns
 * Premium (iap_subscriptions -> profiles). The phone never writes Premium.
 * Android: until the server has Google Play credentials it answers
 * google_play_not_configured; then the legacy Android write is used so live
 * Android subscribers keep Premium (migration 122 ignores it once deployed —
 * configure Google Play first, see DEPLOY_CHECKLIST_AI_UPDATES.md).
 */
export const reconcilePremiumAfterAuth = async (userId: string): Promise<void> => {
  if (!hasIapSkuConfiguration()) {
    return;
  }

  try {
    await connectIap();
    await syncKnownPurchasesWithBackend();
  } catch (error) {
    if (error instanceof GooglePlayNotConfiguredError) {
      await legacyAndroidProfileSync(userId).catch((e) => console.warn('legacy Android sync failed:', e));
      return;
    }
    console.warn('reconcilePremiumAfterAuth failed:', error);
  }
};

type CreditsListener = () => void;
const creditsListeners = new Set<CreditsListener>();

/** Screens showing the credit balance subscribe to refresh after a pack purchase. */
export const subscribeToCreditsChanged = (listener: CreditsListener): (() => void) => {
  creditsListeners.add(listener);
  return () => {
    creditsListeners.delete(listener);
  };
};

const notifyCreditsChanged = () => {
  creditsListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  });
};

/**
 * Credit pack purchase: the server verifies with Apple/Google and grants the
 * credits (idempotent). Only then is the transaction finished (consumed).
 * If verification fails the purchase stays unfinished and is retried by
 * reconcilePremiumAfterAuth on next launch.
 */
export const processCreditPackPurchase = async (purchase: Purchase): Promise<BackendIapVerificationResult | null> => {
  if (!isCreditPackProduct(purchase.productId)) {
    return null;
  }
  const environment =
    purchase.platform === 'ios' && 'environmentIOS' in purchase
      ? (purchase as PurchaseIOS).environmentIOS ?? null
      : null;
  if ((environment ?? '').toLowerCase() === 'xcode') {
    // Local StoreKit files cannot be verified; never grant credits for them.
    await finishTransaction({ purchase, isConsumable: true });
    return null;
  }
  const result = await verifyPurchaseWithBackend({
    purchaseToken: purchase.purchaseToken,
    transactionId: purchase.transactionId ?? null,
    productId: purchase.productId,
    environment,
    platform: purchase.platform === 'android' ? 'android' : 'ios',
  });
  await finishTransaction({ purchase, isConsumable: true });
  notifyCreditsChanged();
  return result;
};

/**
 * Complete a subscription purchase: the server verifies it (App Store or
 * Google Play) and updates Premium; then the transaction is finished.
 */
export const processPremiumPurchaseFromStore = async (
  purchase: Purchase,
  userId: string,
): Promise<void> => {
  if (!isPremiumSku(purchase.productId)) {
    return;
  }

  if (Platform.OS === 'ios') {
    const environment =
      purchase.platform === 'ios' && 'environmentIOS' in purchase
        ? (purchase as PurchaseIOS).environmentIOS ?? null
        : null;

    if ((environment ?? '').toLowerCase() !== 'xcode') {
      await verifyPurchaseWithBackend({
        purchaseToken: purchase.purchaseToken,
        transactionId: purchase.transactionId ?? null,
        productId: purchase.productId,
        environment,
      });
    }

    await completeSubscriptionTransaction(purchase);
    return;
  }

  try {
    await verifyPurchaseWithBackend({
      purchaseToken: purchase.purchaseToken,
      transactionId: purchase.transactionId ?? null,
      productId: purchase.productId,
      platform: 'android',
    });
  } catch (error) {
    if (!(error instanceof GooglePlayNotConfiguredError)) {
      // Not finished: Play keeps it pending and we retry on next launch.
      throw error;
    }
    // Server not configured yet: keep today's Android behavior so the buyer
    // is not auto-refunded (unacknowledged Play purchases refund after 3 days).
    await completeSubscriptionTransaction(purchase);
    await legacyAndroidProfileSync(userId);
    return;
  }
  await completeSubscriptionTransaction(purchase);
};

export const fetchLatestBackendSubscription = async (
  userId: string,
): Promise<BackendSubscriptionSnapshot | null> => {
  const { data, error } = await supabase
    .from('iap_subscriptions')
    .select(
      'id, product_id, status, is_active, expires_at, auto_renew_status, canceled_at, revoked_at, updated_at',
    )
    .eq('user_id', userId)
    .order('is_active', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as BackendSubscriptionSnapshot | null;
};

export const getActivePremiumSubscriptions = async (): Promise<ActiveSubscription[]> => {
  await connectIap();
  const activeSubscriptions = await getActiveSubscriptions(
    PREMIUM_SUBSCRIPTION_SKUS.length > 0 ? PREMIUM_SUBSCRIPTION_SKUS : undefined,
  );

  return activeSubscriptions.filter(
    (subscription) => subscription.isActive && isPremiumSku(subscription.productId),
  );
};

/**
 * Read-only: does the store report an active Premium subscription on this
 * device? Premium itself is decided by the server; this never writes profiles.
 */
export const syncPremiumStatusWithStore = async (_userId?: string): Promise<boolean> => {
  const activeSubscriptions = await getActivePremiumSubscriptions();
  return activeSubscriptions.length > 0;
};

/**
 * Legacy Android path, used ONLY while the server answers
 * google_play_not_configured. Once migration 122 is applied the database
 * ignores this write (Premium columns are server-owned), so Google Play
 * credentials must be configured before 122 goes live.
 */
const legacyAndroidProfileSync = async (userId: string): Promise<void> => {
  if (Platform.OS !== 'android') {
    return;
  }
  const activeSubscriptions = await getActivePremiumSubscriptions();
  const latestActiveSubscription = pickLatestActiveSubscription(activeSubscriptions);
  const isPremium = activeSubscriptions.length > 0;

  const { error } = await supabase
    .from('profiles')
    .update({
      is_premium: isPremium,
      premium_expires_at: toIsoDateOrNull(latestActiveSubscription?.expirationDateIOS),
    })
    .eq('id', userId);

  if (error) {
    throw error;
  }
};
