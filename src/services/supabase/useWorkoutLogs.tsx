import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_WORKOUT_HORSE, T_WORKOUT_LOG } from "./workoutTypes";

export type T_WORKOUT_TAB = "rider" | "horse";

export function useWorkoutLogs(
  profileId: string | undefined,
  selectedDate: string,
  tab: T_WORKOUT_TAB,
) {
  const [workoutLogs, setWorkoutLogs] = useState<T_WORKOUT_LOG[]>([]);
  const [horses, setHorses] = useState<T_WORKOUT_HORSE[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadHorses = useCallback(async () => {
    if (!profileId) {
      setHorses([]);
      return;
    }
    try {
      const { data, error } = await supabase
        .from("horses")
        .select("id, name")
        .or(`owner_id.eq.${profileId},user_id.eq.${profileId}`)
        .order("name");
      if (error) throw error;
      setHorses((data as T_WORKOUT_HORSE[]) || []);
    } catch (e) {
      console.error("Error loading horses:", e);
      setHorses([]);
    }
  }, [profileId]);

  const loadWorkouts = useCallback(
    async (isRefresh = false) => {
      if (!profileId) {
        setWorkoutLogs([]);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const { data, error } = await supabase
          .from("workout_logs")
          .select("*")
          .eq("user_id", profileId)
          .eq("workout_date", selectedDate)
          .eq("workout_for", tab)
          .order("workout_time", { ascending: false });

        if (error) throw error;
        setWorkoutLogs((data as T_WORKOUT_LOG[]) || []);
      } catch (e) {
        console.error("Error loading workouts:", e);
        setWorkoutLogs([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [profileId, selectedDate, tab],
  );

  const insertWorkout = useCallback(
    async (logData: Record<string, unknown>) => {
      const { error } = await supabase.from("workout_logs").insert(logData);
      if (error) throw error;
      await loadWorkouts(false);
    },
    [loadWorkouts],
  );

  return {
    workoutLogs,
    horses,
    loading,
    refreshing,
    loadHorses,
    loadWorkouts,
    insertWorkout,
  };
}
