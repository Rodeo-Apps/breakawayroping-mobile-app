import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";

export type T_CARE_HORSE = { id: string; name: string };

export type T_CARE_EVENT_ROW = {
  id: string;
  horse_id: string;
  event_type: string;
  title: string;
  description?: string | null;
  scheduled_date: string;
  scheduled_time?: string | null;
  status: string;
  horses?: { name: string } | null;
};

export type T_VIEW_MODE = "day" | "week" | "month";

function startDateStr(d: Date, mode: T_VIEW_MODE): string {
  const date = new Date(d);
  if (mode === "day") return date.toISOString().split("T")[0];
  if (mode === "week") {
    date.setDate(date.getDate() - date.getDay());
    return date.toISOString().split("T")[0];
  }
  date.setDate(1);
  return date.toISOString().split("T")[0];
}

function endDateStr(d: Date, mode: T_VIEW_MODE): string {
  const date = new Date(d);
  if (mode === "day") return date.toISOString().split("T")[0];
  if (mode === "week") {
    date.setDate(date.getDate() - date.getDay() + 6);
    return date.toISOString().split("T")[0];
  }
  date.setMonth(date.getMonth() + 1, 0);
  return date.toISOString().split("T")[0];
}

export type T_NEW_CARE_EVENT = {
  horse_id: string;
  event_type: string;
  title: string;
  description: string;
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes: number;
  status: string;
  is_recurring: boolean;
  reminder_enabled: boolean;
  provider_name: string;
  cost_cents: number;
};

export function useCareScheduler(userId: string | undefined) {
  const [horses, setHorses] = useState<T_CARE_HORSE[]>([]);
  const [events, setEvents] = useState<T_CARE_EVENT_ROW[]>([]);
  const [loading, setLoading] = useState(true);

  const loadHorses = useCallback(async () => {
    if (!userId) {
      setHorses([]);
      return;
    }
    const { data, error } = await supabase
      .from("horses")
      .select("id, name")
      .or(`owner_id.eq.${userId},user_id.eq.${userId}`)
      .order("name");
    if (error) throw error;
    setHorses((data as T_CARE_HORSE[]) ?? []);
  }, [userId]);

  const loadEvents = useCallback(
    async (selectedDate: Date, viewMode: T_VIEW_MODE) => {
      if (!userId) {
        setEvents([]);
        return;
      }
      const start = startDateStr(selectedDate, viewMode);
      const end = endDateStr(selectedDate, viewMode);
      const { data, error } = await supabase
        .from("care_events")
        .select("*, horses(name)")
        .eq("user_id", userId)
        .gte("scheduled_date", start)
        .lte("scheduled_date", end)
        .order("scheduled_date", { ascending: true })
        .order("scheduled_time", { ascending: true });

      if (error) throw error;
      setEvents((data as T_CARE_EVENT_ROW[]) ?? []);
    },
    [userId],
  );

  const refresh = useCallback(
    async (selectedDate: Date, viewMode: T_VIEW_MODE) => {
      if (!userId) {
        setEvents([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        await loadHorses();
        await loadEvents(selectedDate, viewMode);
      } catch (e) {
        console.error(e);
        setEvents([]);
      } finally {
        setLoading(false);
      }
    },
    [userId, loadHorses, loadEvents],
  );

  const createEvent = useCallback(
    async (payload: T_NEW_CARE_EVENT) => {
      if (!userId) throw new Error("Not signed in");
      const { error } = await supabase.from("care_events").insert({
        user_id: userId,
        horse_id: payload.horse_id,
        event_type: payload.event_type,
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        scheduled_date: payload.scheduled_date,
        scheduled_time: payload.scheduled_time || null,
        duration_minutes: payload.duration_minutes,
        status: payload.status || "scheduled",
        is_recurring: payload.is_recurring,
        reminder_enabled: payload.reminder_enabled,
        reminder_minutes_before: 60,
        provider_name: payload.provider_name?.trim() || null,
        cost_cents: Math.round((payload.cost_cents || 0) * 100),
      });
      if (error) throw error;
    },
    [userId],
  );

  const deleteEvent = useCallback(async (eventId: string) => {
    const { error } = await supabase.from("care_events").delete().eq("id", eventId);
    if (error) throw error;
  }, []);

  const markComplete = useCallback(
    async (eventId: string, uid: string) => {
      const { error } = await supabase
        .from("care_events")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
          completed_by: uid,
        })
        .eq("id", eventId);
      if (error) throw error;
    },
    [],
  );

  return {
    horses,
    events,
    loading,
    loadHorses,
    loadEvents,
    refresh,
    createEvent,
    deleteEvent,
    markComplete,
  };
}
