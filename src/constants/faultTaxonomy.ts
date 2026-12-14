/**
 * Breakaway fault taxonomy for the app (team analysis, compare, run detail).
 * Single source of truth is src/constants/breakawayAnalysis.ts, which mirrors
 * supabase/functions/_shared/discipline/breakaway.ts and the SQL
 * fault_categories rows (discipline = breakaway_roping).
 */
import { BREAKAWAY_FAULTS, faultLabel } from '@/constants/breakawayAnalysis';

export { faultLabel };
export const FAULT_TAXONOMY_VERSION = 1;
export const FAULT_CODES: readonly string[] = BREAKAWAY_FAULTS.map((f) => f.code);

export function faultPhase(code: string | null | undefined): string {
  return BREAKAWAY_FAULTS.find((f) => f.code === code)?.phase ?? 'other';
}
