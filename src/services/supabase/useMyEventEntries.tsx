import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { useLoadEffect } from '@/hooks/useLoadEffect';

export type T_RODEO_EVENT_SUMMARY = {
  id: string;
  event_name: string | null;
  start_date: string | null;
  location_name: string | null;
};

export type T_MY_EVENT_ENTRY = {
  id: string;
  event_id: string;
  horse_name: string;
  division: string;
  total_amount_cents: number;
  registration_status: string;
  created_at: string;
  event: T_RODEO_EVENT_SUMMARY | null;
};

type T_REG_ROW = {
  id: string;
  event_id: string;
  horse_name: string;
  division: string;
  total_amount_cents: number;
  registration_status: string;
  created_at: string;
};

const fetchEventsByIds = async (
  ids: string[],
): Promise<Record<string, T_RODEO_EVENT_SUMMARY>> => {
  if (ids.length === 0) return {};
  const { data, error } = await supabase
    .from("rodeo_events")
    .select("id, event_name, start_date, location_name")
    .in("id", ids);
  if (error) throw error;
  const map: Record<string, T_RODEO_EVENT_SUMMARY> = {};
  for (const row of data ?? []) {
    const r = row as T_RODEO_EVENT_SUMMARY;
    map[r.id] = r;
  }
  return map;
};

export const useMyEventEntries = () => {
  const { profile } = useAuth();
  const [entries, setEntries] = useState<T_MY_EVENT_ENTRY[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const profileId = profile?.id;
  const refresh = useCallback(async () => {
    if (!profileId) {
      setEntries([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data, error: qErr } = await supabase
        .from("event_registrations")
        .select(
          "id, event_id, horse_name, division, total_amount_cents, registration_status, created_at",
        )
        .eq("user_id", profileId)
        .order("created_at", { ascending: false });

      if (qErr) throw qErr;

      const rows = (data ?? []) as T_REG_ROW[];
      const eventIds = [...new Set(rows.map((r) => r.event_id).filter(Boolean))];
      const eventMap = await fetchEventsByIds(eventIds);

      setEntries(
        rows.map((r) => ({
          id: r.id,
          event_id: r.event_id,
          horse_name: r.horse_name,
          division: r.division,
          total_amount_cents: r.total_amount_cents,
          registration_status: r.registration_status,
          created_at: r.created_at,
          event: eventMap[r.event_id] ?? null,
        })),
      );
    } catch (e: unknown) {
      setEntries([]);
      setError(
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Could not load entries.",
      );
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useLoadEffect(refresh);

  return { entries, loading, error, refresh };
};
