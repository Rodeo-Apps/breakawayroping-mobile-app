import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import type { T_ATHLETE_PAYMENT_HANDLES } from "./rideBoostTypes";

export function useAthletePaymentHandles(athleteId?: string) {
  const { profile, refreshProfile } = useAuth();
  const [handles, setHandles] = useState<T_ATHLETE_PAYMENT_HANDLES | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!athleteId) {
      setHandles(null);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("venmo_handle, cashapp_tag, paypal_me_url, boosts_enabled")
        .eq("id", athleteId)
        .maybeSingle();
      if (error) throw error;
      setHandles(
        data
          ? {
              venmo_handle: data.venmo_handle ?? null,
              cashapp_tag: data.cashapp_tag ?? null,
              paypal_me_url: data.paypal_me_url ?? null,
              boosts_enabled: Boolean(data.boosts_enabled),
            }
          : null,
      );
    } catch (error) {
      console.error("useAthletePaymentHandles load", error);
      setHandles(null);
    } finally {
      setLoading(false);
    }
  }, [athleteId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveHandles = useCallback(
    async (next: {
      venmo_handle: string;
      cashapp_tag: string;
      paypal_me_url: string;
    }) => {
      if (!profile?.id) throw new Error("Not signed in.");
      const venmo = next.venmo_handle.trim() || null;
      const cashapp = next.cashapp_tag.trim() || null;
      const paypal = next.paypal_me_url.trim() || null;
      const boosts_enabled = Boolean(venmo || cashapp || paypal);
      const { error } = await supabase
        .from("profiles")
        .update({
          venmo_handle: venmo,
          cashapp_tag: cashapp,
          paypal_me_url: paypal,
          boosts_enabled,
          updated_at: new Date().toISOString(),
        })
        .eq("id", profile.id);
      if (error) throw error;
      await refreshProfile();
      await load();
    },
    [load, profile?.id, refreshProfile],
  );

  return { handles, loading, refresh: load, saveHandles };
}
