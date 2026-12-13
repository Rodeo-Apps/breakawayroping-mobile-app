import { Platform } from "react-native";
import type {
  ProductSubscription,
  ProductSubscriptionAndroid,
  ProductSubscriptionIOS,
  SubscriptionPeriod,
} from "react-native-iap";

export type SubscriptionDisplayInfo = {
  title: string;
  durationLabel: string;
  priceLabel: string;
  /** e.g. "$9.99 per month" — combines store price + billing period */
  pricePerPeriodLabel: string;
};

const formatPeriod = (unit: string, count: number): string => {
  const n = Number.isFinite(count) && count > 0 ? count : 1;
  const u = unit.toLowerCase();

  if (u === "day" || u === "days") {
    return n === 1 ? "1 day" : `${n} days`;
  }
  if (u === "week" || u === "weeks") {
    return n === 1 ? "1 week" : `${n} weeks`;
  }
  if (u === "month" || u === "months") {
    return n === 1 ? "1 month" : `${n} months`;
  }
  if (u === "year" || u === "years") {
    return n === 1 ? "1 year" : `${n} years`;
  }

  return n === 1 ? "1 billing period" : `${n} billing periods`;
};

const fromSubscriptionPeriod = (
  period?: SubscriptionPeriod | null,
): string | null => {
  if (!period?.unit || period.unit === "unknown") {
    return null;
  }
  return formatPeriod(period.unit, period.value ?? 1);
};

/** Android Play Billing uses ISO 8601 durations (e.g. P1M, P1Y). */
const parseIso8601BillingPeriod = (iso?: string | null): string | null => {
  if (!iso) return null;
  const normalized = iso.trim().toUpperCase();
  const match = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(normalized);
  if (!match) return null;

  const years = match[1] ? Number.parseInt(match[1], 10) : 0;
  const months = match[2] ? Number.parseInt(match[2], 10) : 0;
  const weeks = match[3] ? Number.parseInt(match[3], 10) : 0;
  const days = match[4] ? Number.parseInt(match[4], 10) : 0;

  if (years > 0) return formatPeriod("year", years);
  if (months > 0) return formatPeriod("month", months);
  if (weeks > 0) return formatPeriod("week", weeks);
  if (days > 0) return formatPeriod("day", days);

  return null;
};

const inferDurationFromSku = (sku: string): string | null => {
  const id = sku.toLowerCase();
  if (id.includes("month")) return "1 month";
  if (id.includes("year") || id.includes("annual")) return "1 year";
  if (id.includes("week")) return "1 week";
  if (id.includes("day")) return "1 day";
  return null;
};

const resolveIosDuration = (product: ProductSubscriptionIOS): string | null => {
  const fromOffers = product.subscriptionOffers?.[0]?.period;
  const fromOffer = fromSubscriptionPeriod(fromOffers);
  if (fromOffer) return fromOffer;

  const fromInfo = product.subscriptionInfoIOS?.subscriptionPeriod;
  if (fromInfo?.unit && fromInfo.unit !== "empty") {
    return formatPeriod(fromInfo.unit, fromInfo.value ?? 1);
  }

  const unit = product.subscriptionPeriodUnitIOS;
  const countRaw = product.subscriptionPeriodNumberIOS;
  if (unit && unit !== "empty") {
    const count = countRaw ? Number.parseInt(countRaw, 10) : 1;
    return formatPeriod(unit, Number.isFinite(count) ? count : 1);
  }

  return null;
};

const resolveAndroidDuration = (
  product: ProductSubscriptionAndroid,
): string | null => {
  const fromOffers = product.subscriptionOffers?.[0]?.period;
  const fromOffer = fromSubscriptionPeriod(fromOffers);
  if (fromOffer) return fromOffer;

  const phases =
    product.subscriptionOffers?.[0]?.pricingPhasesAndroid?.pricingPhaseList ??
    product.subscriptionOfferDetailsAndroid?.[0]?.pricingPhases
      ?.pricingPhaseList;

  const recurringPhase = phases?.find((phase) => phase.recurrenceMode === 1);
  const phase = recurringPhase ?? phases?.[phases.length - 1];
  const fromBillingPeriod = parseIso8601BillingPeriod(phase?.billingPeriod);
  if (fromBillingPeriod) return fromBillingPeriod;

  return null;
};

export const getSubscriptionDurationLabel = (
  product: ProductSubscription,
): string => {
  if (product.platform === "ios") {
    const ios = resolveIosDuration(product);
    if (ios) return ios;
  }

  if (product.platform === "android") {
    const android = resolveAndroidDuration(product);
    if (android) return android;
  }

  return inferDurationFromSku(product.id) ?? "Subscription period";
};

const periodUnitForPricePhrase = (durationLabel: string): string => {
  const lower = durationLabel.toLowerCase();
  if (lower.includes("year")) return "year";
  if (lower.includes("month")) return "month";
  if (lower.includes("week")) return "week";
  if (lower.includes("day")) return "day";
  return "billing period";
};

export const getSubscriptionDisplayInfo = (
  product: ProductSubscription,
): SubscriptionDisplayInfo => {
  const title =
    (product.platform === "ios"
      ? (product as ProductSubscriptionIOS).displayNameIOS
      : null) ??
    product.displayName ??
    product.title;

  const durationLabel = getSubscriptionDurationLabel(product);
  const priceLabel = product.displayPrice;
  const periodUnit = periodUnitForPricePhrase(durationLabel);
  const pricePerPeriodLabel = `${priceLabel} per ${periodUnit}`;

  return {
    title,
    durationLabel,
    priceLabel,
    pricePerPeriodLabel,
  };
};

export type TrialInfo = {
  hasTrial: true;
  durationLabel: string;
};

/** Returns trial info when the product has an Apple Free Trial introductory offer. */
export const getTrialInfo = (product: ProductSubscription): TrialInfo | null => {
  if (product.platform !== "ios") return null;
  const ios = product as ProductSubscriptionIOS;
  if (ios.introductoryPricePaymentModeIOS !== "free-trial") return null;

  const periods = parseInt(String(ios.introductoryPriceNumberOfPeriodsIOS ?? "1"), 10);
  const unit = ios.introductoryPriceSubscriptionPeriodIOS ?? "month";
  return {
    hasTrial: true,
    durationLabel: formatPeriod(unit, Number.isFinite(periods) && periods > 0 ? periods : 1),
  };
};

/** Required auto-renew disclosure for App Store / Play subscription flows. */
export const SUBSCRIPTION_AUTO_RENEW_DISCLOSURE =
  Platform.OS === "ios"
    ? "After your free trial ends, payment will be charged to your Apple ID account. The subscription renews automatically unless you turn off auto-renew at least 24 hours before the end of the current period. Manage or cancel in Settings → Apple ID → Subscriptions."
    : "Payment will be charged to your Google Play account when you confirm. The subscription renews automatically unless you cancel before the renewal date in Google Play → Payments & subscriptions.";
