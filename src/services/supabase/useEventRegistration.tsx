import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_EVENT_HORSE = {
  id: string;
  name: string;
};

export type T_EVENT_REGISTRATION = {
  id: string;
  horse_id: string;
  horse_name: string;
  division: string;
  total_amount_cents: number;
  registration_status: string;
};

type T_CREATE_REGISTRATION_INPUT = {
  eventId: string;
  horse: T_EVENT_HORSE;
  divisions: string[];
  entryFee: number;
};

export const useEventRegistration = (eventId?: string) => {
  const { profile } = useAuth();
  const [horses, setHorses] = useState<T_EVENT_HORSE[]>([]);
  const [registrations, setRegistrations] = useState<T_EVENT_REGISTRATION[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHorses = useCallback(async () => {
    if (!profile?.id) {
      setHorses([]);
      return;
    }

    const { data, error: horsesError } = await supabase
      .from("horses")
      .select("id, name")
      .or(`owner_id.eq.${profile.id},user_id.eq.${profile.id}`)
      .order("name");

    if (horsesError) throw horsesError;
    setHorses((data ?? []) as T_EVENT_HORSE[]);
  }, [profile?.id]);

  const loadRegistrations = useCallback(async () => {
    if (!profile?.id || !eventId) {
      setRegistrations([]);
      return;
    }

    const { data, error: registrationsError } = await supabase
      .from("event_registrations")
      .select("id, horse_id, horse_name, division, total_amount_cents, registration_status")
      .eq("event_id", eventId)
      .eq("user_id", profile.id);

    if (registrationsError) throw registrationsError;
    setRegistrations((data ?? []) as T_EVENT_REGISTRATION[]);
  }, [eventId, profile?.id]);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      await Promise.all([loadHorses(), loadRegistrations()]);
    } catch (e: any) {
      setError(
        typeof e?.message === "string"
          ? e.message
          : "Failed to load registration data",
      );
    } finally {
      setLoading(false);
    }
  }, [loadHorses, loadRegistrations]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const createRegistration = useCallback(
    async ({ eventId, horse, divisions, entryFee }: T_CREATE_REGISTRATION_INPUT) => {
      if (!profile?.id) throw new Error("You must be logged in to register.");

      const entryFeeCents = Math.round((entryFee || 0) * 100);
      const totalAmountCents = entryFeeCents * divisions.length;

      const registrationData = {
        user_id: profile.id,
        event_id: eventId,
        horse_id: horse.id,
        horse_name: horse.name,
        division: divisions.join(","),
        entry_fee_cents: entryFeeCents,
        total_amount_cents: totalAmountCents,
        registration_status: "pending_payment",
        payment_required: totalAmountCents > 0,
        racer_name: profile.name || "",
        racer_email: profile.email || "",
      };

      const { data, error: insertError } = await supabase
        .from("event_registrations")
        .insert(registrationData)
        .select("id, total_amount_cents")
        .single();

      if (insertError) throw insertError;
      return data as { id: string; total_amount_cents: number };
    },
    [profile?.email, profile?.id, profile?.name],
  );

  const markRegistrationConfirmed = useCallback(async (registrationId: string) => {
    const { error: updateError } = await supabase
      .from("event_registrations")
      .update({
        registration_status: "confirmed",
        confirmed_at: new Date().toISOString(),
      })
      .eq("id", registrationId);

    if (updateError) throw updateError;
  }, []);

  return {
    horses,
    registrations,
    loading,
    error,
    refresh,
    createRegistration,
    markRegistrationConfirmed,
  };
};

