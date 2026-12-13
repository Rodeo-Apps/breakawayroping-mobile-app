import { supabase } from "@/lib/supabase";
import type { CoachAccess } from "./types";
import { parseEntitlement } from "@/utils/premiumEntitlement";

/**
 * One answer to "may this person use the coach tools", asked of the database
 * rather than reconstructed on the client.
 *
 * The old gate let anyone through who owned a coaching_team — and anyone can
 * create one, so it gated nothing. `is_verified_coach()` (migration 101) covers
 * both routes in: verified school staff, and private trainers we approved.
 */

export type PrivateCoachApplication = {
  businessName: string;
  city?: string | null;
  state?: string | null;
  website?: string | null;
  socialUrl?: string | null;
  yearsCoaching?: number | null;
  note?: string | null;
};

export async function fetchCoachAccess(userId: string): Promise<CoachAccess> {
  const [{ data: entitlementRow }, { data: verified }, { data: pending }] = await Promise.all([
    supabase.rpc("resolve_entitlement", { p_user_id: userId }),
    supabase.rpc("is_verified_coach", { target_user_id: userId }),
    supabase
      .from("coach_credentials")
      .select("id", { count: "exact", head: false })
      .eq("user_id", userId)
      .eq("status", "pending")
      .limit(1),
  ]);

  const entitlement = parseEntitlement(entitlementRow);
  const isPremium = entitlement.tier !== "none";
  const isVerifiedCoach = verified === true || entitlement.tier === "coach";

  return {
    isPremium,
    isVerifiedCoach,
    canUseCoachTools: entitlement.tier === "coach",
    pendingCredential: Array.isArray(pending) && pending.length > 0,
  };
}

/**
 * Apply as an independent trainer. A person reviews this — there is no
 * automatic route to coach access without a school email or an approval.
 */
export async function requestPrivateCoachVerification(
  input: PrivateCoachApplication,
): Promise<string> {
  const { data, error } = await supabase.rpc("request_private_coach_verification", {
    p_business_name: input.businessName,
    p_city: input.city ?? null,
    p_state: input.state ?? null,
    p_website: input.website ?? null,
    p_social_url: input.socialUrl ?? null,
    p_years_coaching: input.yearsCoaching ?? null,
    p_note: input.note ?? null,
  });
  if (error) throw error;
  return data as string;
}
