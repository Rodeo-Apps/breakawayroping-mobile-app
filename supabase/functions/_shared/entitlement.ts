/**
 * Server-side entitlement + AI credit checks for the analysis functions.
 *
 * The database (migration 123) is the source of truth: spend/refund/grant are
 * SECURITY DEFINER RPCs callable only by the service role, so a rider's app
 * cannot give itself credits. This module wraps those RPCs and holds the pure
 * rules (also mirrored in SQL) so they can be unit tested.
 *
 * Rollout safety: nothing is blocked until `analysis_credit_settings.
 * enforcement_enabled` is true. If migration 123 has not been applied yet the
 * RPCs do not exist; that is treated as "not enforced" (today's behavior) and
 * logged, so deploying the functions before the migration cannot lock riders out.
 */

export type Tier = "none" | "premium" | "coach";
export type AnalysisMode = "full" | "quick";
export type CreditPool = "included" | "pack" | "team";
export type GatedFeature = "walkaround_baseline" | "team_report";

export const PLAN_RULES = {
  premiumMonthlyAllowance: 3,
  freeMonthlyAllowance: 1,
  coachTeamMonthlyPool: 40,
  coachProgramMonthlyPool: 120,
  coachTeamMaxSeats: 10,
} as const;

/** Store product id -> credits. Must match analysis_credit_products (123). */
/**
 * Suite-wide store product id -> credits (Rodeoapps.pro, same in every app).
 * Packs are PREMIUM-ONLY: purchase validation and reserve_analysis_credit both
 * refuse pack credits without active premium. Legacy BarrelConnect ids are
 * honoured so existing purchases keep working after the suite cutover.
 */
export const CREDIT_PACK_PRODUCTS: Record<string, number> = {
  ra_suite_credits_1: 1,
  ra_suite_credits_5: 5,
  ra_suite_credits_10: 10,
  bc_credits_1: 1,
  bc_credits_5: 5,
  bc_credits_10: 10,
};

export const SUITE_SUBSCRIPTION_PRODUCTS = ["ra_suite_premium_monthly", "ra_suite_premium_yearly"] as const;

/** Packs need an active premium (or coach) entitlement at purchase and at spend time. */
export function canUsePackCredits(tier: Tier): boolean {
  return isPaidTier(tier);
}

/** Server rule for pack purchase validation (decided: premium-only packs). */
export function decidePackPurchase(tier: Tier): FeatureAccess {
  return canUsePackCredits(tier)
    ? { allowed: true }
    : { allowed: false, reason: "Credit packs are for Premium members. Upgrade to Premium to buy more analyses." };
}

/** What a tier gets in the output: scaling and walk-around are premium-only, checked here on the server. */
export function decideOutputScope(tier: Tier, mode: AnalysisMode, enforced: boolean): {
  scaling: boolean;
  restingAsymmetry: boolean;
} {
  const paid = isPaidTier(tier) || !enforced;
  return { scaling: paid && mode === "full", restingAsymmetry: paid && mode === "full" };
}

export function isPaidTier(tier: unknown): boolean {
  return tier === "premium" || tier === "coach";
}

export function normalizeTier(tier: unknown): Tier {
  return tier === "premium" || tier === "coach" ? tier : "none";
}

// ---------------------------------------------------------------------------
// Billing periods (mirror of analysis_period_start / analysis_period_end)
// ---------------------------------------------------------------------------
function utcDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d));
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

function anchorIn(y: number, m: number, anchorDay: number): Date {
  return utcDate(y, m, Math.min(anchorDay, daysInMonth(y, m)));
}

/** Start of the monthly period containing `now`. anchorDay null = calendar month. */
export function periodStartFor(anchorDay: number | null, now: Date): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (!anchorDay || anchorDay < 1) return utcDate(y, m, 1);
  const today = utcDate(y, m, now.getUTCDate());
  const cand = anchorIn(y, m, anchorDay);
  if (today.getTime() >= cand.getTime()) return cand;
  return anchorIn(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, anchorDay);
}

/** Exclusive end of the period containing `now` (= start of the next one). */
export function periodEndFor(anchorDay: number | null, now: Date): Date {
  const start = periodStartFor(anchorDay, now);
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth();
  const ny = m === 11 ? y + 1 : y;
  const nm = m === 11 ? 0 : m + 1;
  if (!anchorDay || anchorDay < 1) return utcDate(ny, nm, 1);
  return anchorIn(ny, nm, anchorDay);
}

// ---------------------------------------------------------------------------
// Spend decision (mirror of spend_analysis_credit, personal allowance)
// ---------------------------------------------------------------------------
export type SpendInput = {
  tier: Tier;
  includedUsed: number;
  packBalance: number;
  enforced: boolean;
  premiumAllowance?: number;
  freeAllowance?: number;
};

export type SpendDecision =
  | { allowed: true; pool: CreditPool; mode: AnalysisMode; overAllowance: boolean }
  | { allowed: false; reason: "no_credits" };

export function monthlyAllowance(
  tier: Tier,
  premium: number = PLAN_RULES.premiumMonthlyAllowance,
  free: number = PLAN_RULES.freeMonthlyAllowance,
): number {
  return isPaidTier(tier) ? premium : free;
}

export function decideSpend(input: SpendInput): SpendDecision {
  const total = monthlyAllowance(input.tier, input.premiumAllowance, input.freeAllowance);
  if (input.includedUsed < total) {
    const mode: AnalysisMode = input.enforced && !isPaidTier(input.tier) ? "quick" : "full";
    return { allowed: true, pool: "included", mode, overAllowance: false };
  }
  if (input.packBalance > 0) {
    return { allowed: true, pool: "pack", mode: "full", overAllowance: false };
  }
  if (!input.enforced) {
    return { allowed: true, pool: "included", mode: "full", overAllowance: true };
  }
  return { allowed: false, reason: "no_credits" };
}

/** Team pool size (mirror of spend_analysis_credit, team_run). */
export function teamPoolSize(seatLimit: number | null | undefined, override?: number | null): number {
  if (typeof override === "number" && override >= 0) return override;
  if (typeof seatLimit === "number" && seatLimit > PLAN_RULES.coachTeamMaxSeats) {
    return PLAN_RULES.coachProgramMonthlyPool;
  }
  return PLAN_RULES.coachTeamMonthlyPool;
}

// ---------------------------------------------------------------------------
// Feature gates
// ---------------------------------------------------------------------------
export type FeatureAccess = { allowed: boolean; reason?: string };

/**
 * Walk-around baselines are Premium (or coach); the weekly team report needs
 * the coach tier. Neither is blocked until enforcement is on.
 */
export function decideFeatureAccess(feature: GatedFeature, tier: Tier, enforced: boolean): FeatureAccess {
  if (!enforced) return { allowed: true };
  if (feature === "walkaround_baseline") {
    return isPaidTier(tier)
      ? { allowed: true }
      : { allowed: false, reason: "Walk-around baselines are a Premium feature. Upgrade to Premium to capture one." };
  }
  if (feature === "team_report") {
    return tier === "coach"
      ? { allowed: true }
      : { allowed: false, reason: "Team reports need an active Coach plan." };
  }
  return { allowed: false, reason: "Unknown feature" };
}

// ---------------------------------------------------------------------------
// RPC wrappers
// ---------------------------------------------------------------------------
// Any supabase-js client (its generics differ between functions), or a test double.
// deno-lint-ignore no-explicit-any
type RpcClient = any;

type RpcError = { code?: string; message?: string } | null | undefined;

/** True when the RPC/table is missing, i.e. migration 123 is not applied yet. */
export function isMissingObjectError(error: RpcError): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const msg = String(error.message ?? "").toLowerCase();
  return (
    code === "PGRST202" || // function not found in schema cache
    code === "PGRST205" || // table not found in schema cache
    code === "42883" || // undefined_function
    code === "42P01" || // undefined_table
    msg.includes("could not find the function") ||
    msg.includes("does not exist")
  );
}

export class CreditCheckUnavailableError extends Error {
  constructor() {
    super("The credit check is temporarily unavailable. Please try again in a minute.");
  }
}

export type SpendResult = {
  tier?: Tier;
  allowed: boolean;
  enforced: boolean;
  ledgerId: string | null;
  mode: AnalysisMode;
  pool: CreditPool | null;
  reason?: string;
  /** Migration 123 not applied: nothing recorded, today's behavior. */
  ledgerUnavailable: boolean;
  summary: Record<string, unknown>;
};

export async function spendCredit(
  service: RpcClient,
  args: { userId: string; feature: "run" | "team_run"; analysisRef?: string | null; teamId?: string | null },
): Promise<SpendResult> {
  const { data, error } = await service.rpc("spend_analysis_credit", {
    p_user_id: args.userId,
    p_feature: args.feature,
    p_analysis_ref: args.analysisRef ?? null,
    p_team_id: args.teamId ?? null,
  });
  if (error) {
    if (isMissingObjectError(error)) {
      console.warn("credits: spend_analysis_credit missing (migration 123 not applied) - not enforced");
      return {
        allowed: true,
        enforced: false,
        ledgerId: null,
        mode: "full",
        pool: null,
        ledgerUnavailable: true,
        summary: {},
      };
    }
    console.error("credits: spend failed:", error.message);
    throw new CreditCheckUnavailableError();
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const allowed = row.allowed === true;
  if (row.over_allowance === true) {
    console.log(`credits: user ${args.userId} is over the ${args.feature} allowance (not enforced yet)`);
  }
  return {
    allowed,
    enforced: row.enforced === true,
    ledgerId: typeof row.ledger_id === "string" ? row.ledger_id : null,
    mode: row.mode === "quick" ? "quick" : "full",
    pool: (row.pool as CreditPool) ?? null,
    reason: typeof row.reason === "string" ? row.reason : undefined,
    ledgerUnavailable: false,
    summary: row,
  };
}

/** Best effort: a refund failure is logged, never thrown over the real error. */
export async function refundCredit(service: RpcClient, ledgerId: string | null, reason: string): Promise<void> {
  if (!ledgerId) return;
  try {
    const { error } = await service.rpc("refund_analysis_credit", {
      p_ledger_id: ledgerId,
      p_reason: reason,
    });
    if (error) console.error("credits: refund failed:", ledgerId, error.message);
  } catch (e) {
    console.error("credits: refund threw:", ledgerId, e instanceof Error ? e.message : e);
  }
}

/** Tier from resolve_entitlement (120) and the enforcement switch (123). */
export async function getAccessContext(
  service: RpcClient,
  userId: string,
): Promise<{ tier: Tier; enforced: boolean }> {
  let tier: Tier = "none";
  const { data: ent, error: entErr } = await service.rpc("resolve_entitlement", { p_user_id: userId });
  if (entErr) {
    console.error("entitlement: resolve_entitlement failed:", entErr.message);
  } else {
    tier = normalizeTier((ent as Record<string, unknown> | null)?.tier);
  }

  let enforced = false;
  const { data: settings, error: setErr } = await service
    .from("analysis_credit_settings")
    .select("enforcement_enabled")
    .eq("id", true)
    .maybeSingle();
  if (setErr) {
    // Missing table = migration 123 not applied = limits off (today's behavior).
    if (!isMissingObjectError(setErr)) {
      console.error("entitlement: settings read failed:", setErr.message);
    }
  } else {
    enforced = settings?.enforcement_enabled === true;
  }
  // Limits are on but we could not read the tier: do not wrongly lock out a paying rider.
  if (enforced && entErr) throw new CreditCheckUnavailableError();
  return { tier, enforced };
}

export const NO_CREDITS_MESSAGE =
  "You've used this month's AI analyses. Buy a credit pack or wait for your allowance to reset.";
export const TEAM_POOL_EMPTY_MESSAGE =
  "This team has used all of this month's AI analyses. The pool resets on the 1st.";

/** Shape the app reads to show a paywall instead of a generic error. */
export function noCreditsBody(spend: SpendResult, teamPool = false): Record<string, unknown> {
  return {
    success: false,
    error: teamPool ? TEAM_POOL_EMPTY_MESSAGE : NO_CREDITS_MESSAGE,
    code: teamPool ? "team_pool_empty" : "no_credits",
    credits: spend.summary,
  };
}


/**
 * Suite pool (migration 2001): reserve BEFORE the AI call, commit after the
 * result is saved, refund on gate rejection or failure. One per-user lock
 * covers every app, so concurrent runs in two apps can't spend the same credit.
 * Free users get the per-app Quick Check only; pack credits are skipped unless
 * premium is active (frozen when premium lapses).
 */
export async function reserveCredit(
  service: RpcClient,
  args: { userId: string; appKey: string; analysisRef?: string | null },
): Promise<SpendResult> {
  const { data, error } = await service.rpc("reserve_analysis_credit", {
    p_user_id: args.userId,
    p_app_key: args.appKey,
    p_analysis_ref: args.analysisRef ?? null,
  });
  if (error) {
    if (isMissingObjectError(error)) {
      console.warn("credits: reserve_analysis_credit missing (suite migration not applied) - falling back to spend");
      return await spendCredit(service, { userId: args.userId, feature: "run", analysisRef: args.analysisRef });
    }
    console.error("credits: reserve failed:", error.message);
    throw new CreditCheckUnavailableError();
  }
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    allowed: row.allowed === true,
    enforced: row.enforced === true,
    ledgerId: typeof row.ledger_id === "string" ? row.ledger_id : null,
    mode: row.mode === "quick" ? "quick" : "full",
    pool: (row.pool as CreditPool) ?? null,
    reason: typeof row.reason === "string" ? row.reason : undefined,
    ledgerUnavailable: false,
    summary: row,
    tier: normalizeTier(row.tier),
  };
}

/** Marks a reserved credit as used once the analysis is saved. Best effort. */
export async function commitCredit(service: RpcClient, ledgerId: string | null): Promise<void> {
  if (!ledgerId) return;
  const { error } = await service.rpc("commit_analysis_credit", { p_ledger_id: ledgerId });
  if (error && !isMissingObjectError(error)) console.error("credits: commit failed:", ledgerId, error.message);
}
