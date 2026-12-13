import { supabase } from "@/lib/supabase";

/**
 * Records a view of a horse profile by the currently authenticated user.
 *
 * Backed by the `record_horse_view` Postgres RPC (migration 086), which:
 *  - Ignores the horse owner viewing their own horse.
 *  - De-duplicates to at most one recorded view per viewer / horse / day.
 *
 * This is intentionally fire-and-forget: a failure to record a view must
 * never block or interrupt the user looking at the horse profile.
 */
export async function recordHorseView(horseId?: string | null): Promise<void> {
  if (!horseId) return;
  try {
    await supabase.rpc("record_horse_view", { p_horse_id: horseId });
  } catch {
    // Non-critical analytics write — swallow errors silently.
  }
}
