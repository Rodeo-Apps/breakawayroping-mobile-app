import { useCallback, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchRodeoEvent, type EventItem } from './rodeoEvents';
import { useLoadEffect } from '@/hooks/useLoadEffect';

export function useGetEventDetails(eventId?: string) {
  const [event, setEvent] = useState<EventItem | null>(null);
  const [producerName, setProducerName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const data = await fetchRodeoEvent(eventId);
      setEvent(data);

      if (data?.producer_id) {
        const { data: prod } = await supabase
          .from('profiles')
          .select('full_name:name')
          .eq('id', data.producer_id)
          .maybeSingle();
        setProducerName(prod?.full_name ?? null);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useLoadEffect(load);

  return { event, producerName, loading, error, refetch: load };
}
