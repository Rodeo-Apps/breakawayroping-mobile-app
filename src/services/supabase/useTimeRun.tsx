import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type T_TIME_RUN_DETAILS = {
  id: string;
  time_seconds: number;
  time_division?: string | null;
  barrel1_time?: number | null;
  barrel2_time?: number | null;
  barrel3_time?: number | null;
  status?: string | null;
  run_date?: string | null;
  created_at?: string;
};

const timeRunCache = new Map<string, T_TIME_RUN_DETAILS>();

export const useTimeRun = (run_id?: string | null) => {
  const [run, setRun] = useState<T_TIME_RUN_DETAILS | null>(() =>
    run_id ? (timeRunCache.get(run_id) ?? null) : null,
  );
  const [loading, setLoading] = useState(() =>
    run_id ? !timeRunCache.has(run_id) : false,
  );
  const [error, setError] = useState<string | null>(null);

  const loadRun = useCallback(async () => {
    if (!run_id) {
      setRun(null);
      setError(null);
      setLoading(false);
      return;
    }

    const cached = timeRunCache.get(run_id);
    if (cached) {
      setRun(cached);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data, error: runError } = await supabase
        .from("runs")
        .select(
          "id, time_seconds, time_division, barrel1_time, barrel2_time, barrel3_time, status, run_date, created_at",
        )
        .eq("id", run_id)
        .maybeSingle();

      if (runError) throw runError;

      if (!data) {
        setRun(null);
        setError("Run not found");
        return;
      }

      const next = data as T_TIME_RUN_DETAILS;
      timeRunCache.set(run_id, next);
      setRun(next);
    } catch (e: any) {
      setRun(null);
      setError(
        typeof e?.message === "string"
          ? e.message
          : "Failed to load run details",
      );
    } finally {
      setLoading(false);
    }
  }, [run_id]);

  useEffect(() => {
    void loadRun();
  }, [loadRun]);

  return {
    run,
    loading,
    error,
  };
};
