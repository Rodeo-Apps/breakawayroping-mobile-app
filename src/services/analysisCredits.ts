import { supabase } from '@/lib/supabase';
import { app } from '@/constants/theme';

/**
 * Server-side AI analysis credit balance (suite pool, migration 2001,
 * get_my_suite_credits). The server is the only thing that spends credits;
 * the app just shows the balance.
 */
export type AnalysisCreditSummary = {
  tier: 'none' | 'premium' | 'coach';
  /** false = limits are not switched on yet; the app keeps today's behavior. */
  enforced: boolean;
  /** Free = "quick" check, Premium/Coach = "full" analysis. */
  included_mode: 'full' | 'quick';
  period_start: string | null;
  period_end: string | null;
  included_total: number;
  included_used: number;
  included_remaining: number;
  /** Credit-pack analyses (never expire). */
  pack_balance: number;
  total_remaining: number;
};

const toNumber = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export function parseAnalysisCreditSummary(raw: unknown): AnalysisCreditSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  let r = raw as Record<string, unknown>;
  const tier = r.tier === 'premium' || r.tier === 'coach' ? r.tier : 'none';
  // Suite pool shape (get_my_suite_credits): 3 shared full analyses for premium,
  // 1 Quick Check per app for free. Pack credits count only while premium is active.
  if ('premium_full_remaining' in r) {
    const paid = tier !== 'none';
    const packs = paid ? toNumber(r.pack_balance) : 0;
    const remaining = paid ? toNumber(r.premium_full_remaining) : toNumber(r.free_quick_remaining);
    r = {
      ...r,
      included_mode: paid ? 'full' : 'quick',
      included_total: paid ? r.premium_allowance : r.free_quick_allowance,
      included_used: paid ? r.premium_full_used : r.free_quick_used,
      included_remaining: remaining,
      pack_balance: packs,
      total_remaining: remaining + packs,
    };
  }
  return {
    tier,
    enforced: r.enforced === true,
    included_mode: r.included_mode === 'full' ? 'full' : 'quick',
    period_start: typeof r.period_start === 'string' ? r.period_start : null,
    period_end: typeof r.period_end === 'string' ? r.period_end : null,
    included_total: toNumber(r.included_total),
    included_used: toNumber(r.included_used),
    included_remaining: toNumber(r.included_remaining),
    pack_balance: toNumber(r.pack_balance),
    total_remaining: toNumber(r.total_remaining),
  };
}

/**
 * Null when the balance cannot be read (not signed in, network error, or the
 * credits migration is not deployed yet). Callers must then keep today's
 * behavior instead of blocking the rider.
 */
export async function getMyAnalysisCredits(): Promise<AnalysisCreditSummary | null> {
  try {
    const { data, error } = await supabase.rpc('get_my_suite_credits', { p_app_key: app.disciplineKey });
    if (error) {
      if (__DEV__) console.warn('get_my_analysis_credits unavailable:', error.message);
      return null;
    }
    return parseAnalysisCreditSummary(data);
  } catch (e) {
    if (__DEV__) console.warn('get_my_analysis_credits failed:', e);
    return null;
  }
}

/** One short line for the UI, e.g. "2 of 3 analyses left this month · 5 pack credits". */
export function describeAnalysisCredits(c: AnalysisCreditSummary): string {
  const kind = c.included_mode === 'full' ? 'AI analyses' : 'Quick Checks';
  const included =
    c.included_total > 0 ? `${c.included_remaining} of ${c.included_total} ${kind} left this month` : null;
  const packs = c.pack_balance > 0 ? `${c.pack_balance} pack credit${c.pack_balance === 1 ? '' : 's'}` : null;
  return [included, packs].filter(Boolean).join(' · ') || 'No analyses left this month';
}

/** When the next monthly allowance starts, e.g. "Dec 1". */
export function formatCreditsResetDate(c: AnalysisCreditSummary): string | null {
  if (!c.period_end) return null;
  const d = new Date(c.period_end);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
