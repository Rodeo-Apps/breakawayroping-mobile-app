import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import type {
  T_BOOST_PAYMENT_METHOD,
  T_BOOST_REASON_CODE,
  T_BOOST_TOTALS,
  T_RIDE_BOOST,
} from "./rideBoostTypes";

const EMPTY_TOTALS: T_BOOST_TOTALS = { boost_count: 0, total_cents: 0 };

function sumTotals(rows: { amount_cents: number }[] | null): T_BOOST_TOTALS {
  if (!rows?.length) return EMPTY_TOTALS;
  return {
    boost_count: rows.length,
    total_cents: rows.reduce((sum, row) => sum + (row.amount_cents || 0), 0),
  };
}

export function useRideBoosts(athleteId?: string, postId?: string) {
  const { profile } = useAuth();
  const [athleteTotals, setAthleteTotals] = useState<T_BOOST_TOTALS>(EMPTY_TOTALS);
  const [postTotals, setPostTotals] = useState<T_BOOST_TOTALS>(EMPTY_TOTALS);
  const [myBoosts, setMyBoosts] = useState<T_RIDE_BOOST[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!athleteId && !postId && !profile?.id) return;
    setLoading(true);
    try {
      if (athleteId) {
        const { data, error } = await supabase
          .from("ride_boosts")
          .select("amount_cents")
          .eq("athlete_id", athleteId);
        if (error) throw error;
        setAthleteTotals(sumTotals(data));
      } else {
        setAthleteTotals(EMPTY_TOTALS);
      }

      if (postId) {
        const { data, error } = await supabase
          .from("ride_boosts")
          .select("amount_cents")
          .eq("post_id", postId);
        if (error) throw error;
        setPostTotals(sumTotals(data));
      } else {
        setPostTotals(EMPTY_TOTALS);
      }

      if (profile?.id) {
        const { data, error } = await supabase
          .from("ride_boosts")
          .select("*")
          .eq("fan_id", profile.id)
          .order("created_at", { ascending: false });
        if (error) throw error;
        setMyBoosts((data as T_RIDE_BOOST[]) ?? []);
      }
    } catch (error) {
      console.error("useRideBoosts load", error);
    } finally {
      setLoading(false);
    }
  }, [athleteId, postId, profile?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const createBoost = useCallback(
    async (input: {
      athleteId: string;
      amountCents: number;
      reasonCode: T_BOOST_REASON_CODE;
      reasonNote?: string;
      paymentMethod: T_BOOST_PAYMENT_METHOD;
      postId?: string | null;
      runId?: string | null;
    }) => {
      if (!profile?.id) throw new Error("Sign in to send a boost.");
      const { error } = await supabase.from("ride_boosts").insert({
        fan_id: profile.id,
        athlete_id: input.athleteId,
        post_id: input.postId || null,
        run_id: input.runId || null,
        amount_cents: input.amountCents,
        reason_code: input.reasonCode,
        reason_note: input.reasonNote?.trim() || null,
        payment_method: input.paymentMethod,
        status: "pledged",
        disclaimer_ack: true,
      });
      if (error) throw error;
      await load();
    },
    [load, profile?.id],
  );

  const retractBoost = useCallback(
    async (boostId: string) => {
      if (!profile?.id) return;
      const { error } = await supabase
        .from("ride_boosts")
        .delete()
        .eq("id", boostId)
        .eq("fan_id", profile.id);
      if (error) throw error;
      await load();
    },
    [load, profile?.id],
  );

  return {
    athleteTotals,
    postTotals,
    myBoosts,
    loading,
    refresh: load,
    createBoost,
    retractBoost,
  };
}
