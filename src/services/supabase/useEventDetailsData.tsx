import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export interface EventDetailsItem {
  id: string;
  event_name: string;
  event_type: string;
  organization: string | null;
  start_date: string;
  end_date: string;
  location_name: string;
  address: string | null;
  entry_fee: number;
  max_entries: number | null;
  prize_pool_cents: number;
  status: string;
  payout_structure: any;
  producer_id: string;
  country: string;
  currency: string;
}

export interface EventHorse {
  id: string;
  name: string;
}

type CreateEventRegistrationInput = {
  userId: string;
  eventId: string;
  horse: EventHorse;
  divisions: string[];
  entryFee: number;
  racerName?: string;
  racerEmail?: string;
};

export const useEventDetailsData = (eventId?: string, userId?: string) => {
  const [event, setEvent] = useState<EventDetailsItem | null>(null);
  const [horses, setHorses] = useState<EventHorse[]>([]);
  const [userRegistrations, setUserRegistrations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEventDetails = useCallback(async () => {
    if (!eventId) return;
    const { data, error: eventError } = await supabase
      .from('rodeo_events')
      .select('*')
      .eq('id', eventId)
      .single();

    if (eventError) throw eventError;
    setEvent(data as EventDetailsItem);
  }, [eventId]);

  const loadHorses = useCallback(async () => {
    if (!userId) {
      setHorses([]);
      return;
    }

    const { data, error: horsesError } = await supabase
      .from('horses')
      .select('id, name')
      .or(`owner_id.eq.${userId},user_id.eq.${userId}`)
      .order('name');

    if (horsesError) throw horsesError;
    setHorses((data || []) as EventHorse[]);
  }, [userId]);

  const loadUserRegistrations = useCallback(async () => {
    if (!eventId || !userId) {
      setUserRegistrations([]);
      return;
    }

    const { data, error: registrationError } = await supabase
      .from('event_registrations')
      .select('*')
      .eq('event_id', eventId)
      .eq('user_id', userId);

    if (registrationError) throw registrationError;
    setUserRegistrations(data || []);
  }, [eventId, userId]);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      await Promise.all([loadEventDetails(), loadHorses(), loadUserRegistrations()]);
    } catch (e: any) {
      setError(e?.message || 'Failed to load event details');
    } finally {
      setLoading(false);
    }
  }, [loadEventDetails, loadHorses, loadUserRegistrations]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const createRegistration = useCallback(
    async ({
      userId,
      eventId,
      horse,
      divisions,
      entryFee,
      racerName,
      racerEmail,
    }: CreateEventRegistrationInput) => {
      const entryFeeCents = Math.round((entryFee || 0) * 100);
      const totalAmountCents = entryFeeCents * divisions.length;

      const registrationData = {
        user_id: userId,
        event_id: eventId,
        horse_id: horse.id,
        horse_name: horse.name,
        division: divisions.join(','),
        entry_fee_cents: entryFeeCents,
        total_amount_cents: totalAmountCents,
        registration_status: 'pending_payment',
        payment_required: totalAmountCents > 0,
        racer_name: racerName || '',
        racer_email: racerEmail || '',
      };

      const { data, error: insertError } = await supabase
        .from('event_registrations')
        .insert(registrationData)
        .select()
        .single();

      if (insertError) throw insertError;

      return {
        registration: data,
        totalAmountCents,
      };
    },
    [],
  );

  const confirmRegistration = useCallback(async (registrationId: string) => {
    const { error: updateError } = await supabase
      .from('event_registrations')
      .update({
        registration_status: 'confirmed',
        confirmed_at: new Date().toISOString(),
      })
      .eq('id', registrationId);

    if (updateError) throw updateError;
  }, []);

  return {
    event,
    horses,
    userRegistrations,
    loading,
    error,
    refresh,
    loadUserRegistrations,
    createRegistration,
    confirmRegistration,
  };
};

