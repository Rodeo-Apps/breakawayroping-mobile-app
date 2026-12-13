import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import {
  computeRunStats,
  type T_PROGRESS_RUN,
  type T_RUNS_STATS,
} from "@/utils/runProgressStats";

export type T_TIME_FILTER = "all" | "30" | "90";

export const useMyRunsProgress = () => {
  const { profile } = useAuth();
  const [runs, setRuns] = useState<T_PROGRESS_RUN[]>([]);
  const [horseNamesMap, setHorseNamesMap] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<T_TIME_FILTER>("all");
  const [selectedDivision, setSelectedDivision] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const stats: T_RUNS_STATS = useMemo(() => computeRunStats(runs), [runs]);

  const loadRuns = useCallback(async () => {
    if (!profile?.id) {
      setRuns([]);
      setHorseNamesMap({});
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      let query = supabase
        .from("runs")
        .select("*")
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false });

      if (filter !== "all") {
        const days = filter === "30" ? 30 : 90;
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - days);
        query = query.gte("created_at", cutoffDate.toISOString());
      }

      const { data, error } = await query;

      if (error) throw error;

      const runsData = (data || []) as T_PROGRESS_RUN[];
      setRuns(runsData);

      const horseIds = [
        ...new Set(runsData.map((r) => r.horse_id).filter(Boolean)),
      ] as string[];
      if (horseIds.length > 0) {
        const { data: horsesData } = await supabase
          .from("horses")
          .select("id, name")
          .in("id", horseIds);
        const map: Record<string, string> = {};
        (horsesData || []).forEach((h: { id: string; name: string | null }) => {
          map[h.id] = h.name || "";
        });
        setHorseNamesMap(map);
      } else {
        setHorseNamesMap({});
      }
    } catch (e) {
      console.error("Error loading runs:", e);
      setRuns([]);
      setHorseNamesMap({});
    } finally {
      setLoading(false);
    }
  }, [profile?.id, filter]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const refresh = useCallback(async () => {
    await loadRuns();
  }, [loadRuns]);

  const filteredRuns = useMemo(
    () =>
      selectedDivision
        ? runs.filter((r) => r.time_division === selectedDivision)
        : runs,
    [runs, selectedDivision],
  );

  return {
    runs,
    horseNamesMap,
    stats,
    filter,
    setFilter,
    selectedDivision,
    setSelectedDivision,
    filteredRuns,
    loading,
    refresh,
  };
};
