import type { Profile } from "@/types";

/** Free plan: max horse profiles owned before subscription is required. */
export const FREE_TIER_MAX_HORSES = 3;

/** Free plan: max AI run insights that can be generated without Premium. */
export const FREE_TIER_MAX_AI_INSIGHTS = 1;

/**
 * Legacy free-plan rule: max stored video analyses without Premium. Used only
 * while server credit enforcement is off. Once the owner switches it on, the
 * server balance (get_my_analysis_credits) decides: Free = 1 Quick Check a
 * month, Premium = 3 full analyses a month, plus credit packs. Nothing is
 * unlimited.
 */
export const FREE_TIER_MAX_VIDEO_ANALYSES = 1;

export type EntitlementTier = "none" | "premium" | "coach";
export type EntitlementSource = "none" | "paid_self" | "sponsored_team";

export type Entitlement = {
  tier: EntitlementTier;
  source: EntitlementSource;
  team_id: string | null;
  team_name: string | null;
  coach_name: string | null;
  school_name: string | null;
  summary: string;
};

export const NONE_ENTITLEMENT: Entitlement = {
  tier: "none",
  source: "none",
  team_id: null,
  team_name: null,
  coach_name: null,
  school_name: null,
  summary: "Free",
};

let cachedEntitlement: Entitlement | null = null;

/** Keep the last resolver answer so gates that only have `profile` still agree with the DB. */
export function setCachedEntitlement(value: Entitlement | null) {
  cachedEntitlement = value;
}

export function getCachedEntitlement(): Entitlement | null {
  return cachedEntitlement;
}

export function parseEntitlement(raw: unknown): Entitlement {
  if (!raw || typeof raw !== "object") return NONE_ENTITLEMENT;
  const row = raw as Record<string, unknown>;
  const tier = row.tier === "premium" || row.tier === "coach" ? row.tier : "none";
  const source =
    row.source === "paid_self" || row.source === "sponsored_team" ? row.source : "none";
  return {
    tier,
    source,
    team_id: typeof row.team_id === "string" ? row.team_id : null,
    team_name: typeof row.team_name === "string" ? row.team_name : null,
    coach_name: typeof row.coach_name === "string" ? row.coach_name : null,
    school_name: typeof row.school_name === "string" ? row.school_name : null,
    summary: typeof row.summary === "string" ? row.summary : "Free",
  };
}

export const hasPremiumTier = (entitlement?: Entitlement | null): boolean =>
  entitlement?.tier === "premium" || entitlement?.tier === "coach";

export const hasCoachTier = (entitlement?: Entitlement | null): boolean =>
  entitlement?.tier === "coach";

const isFutureTimestamp = (value: string | null | undefined): boolean => {
  if (!value) {
    return false;
  }
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) {
    return false;
  }
  return t > Date.now();
};

/** Lifetime access granted via promo code or admin flag in Supabase. */
export const hasLifetimeAccess = (
  profile: Profile | null | undefined,
): boolean => profile?.has_lifetime_access === true;

/** Active promo-code access (time-limited, stored on profile). */
export const hasActivePromoAccess = (
  profile: Profile | null | undefined,
): boolean => isFutureTimestamp(profile?.promo_expires_at);

/** Active in-app purchase subscription synced to profile. */
export const hasActiveIapAccess = (
  profile: Profile | null | undefined,
): boolean => {
  if (!profile?.is_premium) {
    return false;
  }
  const expires = profile.premium_expires_at;
  if (!expires) {
    return true;
  }
  return isFutureTimestamp(expires);
};

/**
 * Premium access for gated features.
 * Resolver tier wins when it is premium/coach. Otherwise fall back to
 * lifetime / promo / IAP flags so a redeemed promo still unlocks features
 * if the resolver has not loaded yet.
 */
export const hasActivePremiumAccess = (
  profile: Profile | null | undefined,
  entitlement: Entitlement | null | undefined = cachedEntitlement,
): boolean => {
  if (hasPremiumTier(entitlement)) {
    return true;
  }
  return (
    hasLifetimeAccess(profile) ||
    hasActivePromoAccess(profile) ||
    hasActiveIapAccess(profile)
  );
};

/** Show subscription plans when the person is not already covered by lifetime/promo. */
export const shouldShowSubscriptionPlans = (
  profile: Profile | null | undefined,
  entitlement: Entitlement | null | undefined = cachedEntitlement,
): boolean => {
  if (entitlement?.source === "sponsored_team") return true;
  return !hasLifetimeAccess(profile) && !hasActivePromoAccess(profile);
};

/**
 * Hide in-app promo entry once lifetime or store Premium is already on.
 * Store Premium (IAP / NFR offer codes) must not stack with BC promo codes.
 */
export const shouldShowPromoCodeEntry = (
  profile: Profile | null | undefined,
): boolean => !hasLifetimeAccess(profile) && !hasActiveIapAccess(profile);

export const canAddHorseOnFreeTier = (
  isPremium: boolean,
  existingHorseCount: number,
): boolean => isPremium || existingHorseCount < FREE_TIER_MAX_HORSES;

export const canGenerateAiInsightOnFreeTier = (
  isPremium: boolean,
  existingInsightCount: number,
): boolean => isPremium || existingInsightCount < FREE_TIER_MAX_AI_INSIGHTS;

export const canCreateVideoAnalysisOnFreeTier = (
  isPremium: boolean,
  existingAnalysisCount: number,
): boolean => isPremium || existingAnalysisCount < FREE_TIER_MAX_VIDEO_ANALYSES;
