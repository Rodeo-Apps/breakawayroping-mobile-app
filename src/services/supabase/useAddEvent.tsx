import { useCallback, useState } from "react";
import { assertSupabaseConfigured, supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_ADD_EVENT_PAYLOAD = {
  event_name: string;
  event_type: string;
  organization?: string | null;
  description?: string | null;
  start_date: string;
  end_date: string;
  location_name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  entry_fee: number;
  max_entries?: number | null;
  prize_pool_cents: number;
  status: "published";
  country: string;
  currency: string;
  payout_structure: {
    divisions: string[];
    rules?: string | null;
    registration_deadline: string;
  };
};

export const useAddEvent = () => {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addEvent = useCallback(
    async (payload: T_ADD_EVENT_PAYLOAD) => {
      if (!profile?.id) {
        throw new Error("You must be logged in to create an event.");
      }

      try {
        setLoading(true);
        setError(null);
        assertSupabaseConfigured();

        const row = {
          producer_id: profile.id,
          ...payload,
        };

        const insertRes = await supabase
          .from("rodeo_events")
          .insert(row)
          .select("id")
          .single();

        if (insertRes.error) throw insertRes.error;
        return insertRes.data;
      } catch (e: any) {
        const nextError =
          typeof e?.message === "string" ? e.message : "Failed to create event";
        setError(nextError);
        throw e;
      } finally {
        setLoading(false);
      }
    },
    [profile?.id],
  );

  return {
    addEvent,
    loading,
    error,
  };
};
