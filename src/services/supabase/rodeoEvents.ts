import { supabase } from '@/lib/supabase';
import { app } from '@/constants/theme';

/** Shape the screens use. Mapped from the shared `rodeo_events` table (BarrelConnect schema). */
export type EventItem = {
  id: string;
  discipline: string | null;
  title: string;
  description: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  start_date: string | null;
  end_date: string | null;
  entries_open: string | null;
  entries_close: string | null;
  producer_id: string | null;
  created_at: string;
};

// '*' so the list also works before migration 2002 adds rodeo_events.discipline.
export const RODEO_EVENT_COLUMNS = '*';

type RodeoEventRow = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Map a rodeo_events row to what the screens render. */
export function mapRodeoEvent(row: RodeoEventRow): EventItem {
  return {
    id: String(row.id),
    discipline: str(row.discipline),
    title: str(row.event_name) ?? str(row.name) ?? 'Rodeo event',
    description: str(row.description),
    location: str(row.location_name) ?? str(row.address),
    city: null,
    state: null,
    start_date: str(row.start_date) ?? str(row.date),
    end_date: str(row.end_date),
    entries_open: null,
    entries_close: null,
    producer_id: str(row.producer_id),
    created_at: str(row.created_at) ?? new Date(0).toISOString(),
  };
}

/**
 * Published upcoming (or live) events for this discipline. Events with no
 * discipline tag are open to every discipline (migration 2002 adds the column).
 */
export async function fetchUpcomingRodeoEvents(): Promise<EventItem[]> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('rodeo_events')
    .select(RODEO_EVENT_COLUMNS)
    .eq('status', 'published')
    .or(`start_date.gte.${now},is_live.eq.true`)
    .order('start_date', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as RodeoEventRow[])
    .map(mapRodeoEvent)
    .filter((e) => e.discipline === null || e.discipline === app.eventType);
}

export async function fetchRodeoEvent(id: string): Promise<EventItem | null> {
  const { data, error } = await supabase
    .from('rodeo_events')
    .select(RODEO_EVENT_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? mapRodeoEvent(data as RodeoEventRow) : null;
}
