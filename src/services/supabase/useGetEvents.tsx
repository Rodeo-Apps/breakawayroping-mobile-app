import { useCallback, useState } from 'react';
import { fetchUpcomingRodeoEvents, type EventItem } from './rodeoEvents';
import { useLoadEffect } from '@/hooks/useLoadEffect';

export type { EventItem };

/**
 * Upcoming published events from the shared rodeo_events table, for this discipline
 * (untagged events are open to every discipline).
 */
export function useGetEvents() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setEvents(await fetchUpcomingRodeoEvents());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useLoadEffect(load);

  return { events, loading, error, refetch: load };
}
