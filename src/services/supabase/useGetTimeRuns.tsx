import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_TIME_RUN_ITEM = {
  id: string;
  horse_id?: string | null;
  horse_name?: string;
  run_date?: string | null;
  time_seconds?: number | null;
  barrel1_time?: number | null;
  barrel2_time?: number | null;
  barrel3_time?: number | null;
  penalties?: number | null;
  created_at?: string;
};

type T_HORSE_ITEM = {
  id: string;
  name: string;
};

export const useGetTimeRuns = () => {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [timeRuns, setTimeRuns] = useState<T_TIME_RUN_ITEM[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadTimeRuns = useCallback(async () => {
    if (!profile?.id) {
      setTimeRuns([]);
      setError(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const { data: runsData, error: runsError } = await supabase
        .from("runs")
        .select(
          "id, horse_id, run_date, time_seconds, barrel1_time, barrel2_time, barrel3_time, penalties, created_at",
        )
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(20);

      if (runsError) throw runsError;
      const mappedRuns = (runsData as T_TIME_RUN_ITEM[]) || [];

      const horseIds = [
        ...new Set(
          mappedRuns
            .map((run) => run.horse_id)
            .filter((horseId): horseId is string => Boolean(horseId)),
        ),
      ];

      let horsesById: Record<string, string> = {};
      if (horseIds.length > 0) {
        const { data: horsesData, error: horsesError } = await supabase
          .from("horses")
          .select("id, name")
          .in("id", horseIds);

        if (horsesError) throw horsesError;

        horsesById = ((horsesData as T_HORSE_ITEM[]) || []).reduce(
          (acc, horse) => {
            acc[horse.id] = horse.name;
            return acc;
          },
          {} as Record<string, string>,
        );
      }

      setTimeRuns(
        mappedRuns.map((run) => ({
          ...run,
          horse_name: run.horse_id ? (horsesById[run.horse_id] ?? "Unknown") : "Not linked",
        })),
      );
    } catch (e: any) {
      setTimeRuns([]);
      setError(
        typeof e?.message === "string" ? e.message : "Failed to load time runs",
      );
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    void loadTimeRuns();
  }, [loadTimeRuns]);

  useFocusEffect(
    useCallback(() => {
      void loadTimeRuns();
    }, [loadTimeRuns]),
  );

  return {
    loading,
    timeRuns,
    error,
  };
};

