import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_AI_INSIGHT_RUN, T_AI_RUN_INSIGHT } from "./aiInsightsTypes";

const PICKER_RUNS_LIMIT = 120;

export function useAiRunInsights(userId: string | undefined) {
  const [insights, setInsights] = useState<T_AI_RUN_INSIGHT[]>([]);
  const [recentRuns, setRecentRuns] = useState<T_AI_INSIGHT_RUN[]>([]);
  const [pickerRuns, setPickerRuns] = useState<T_AI_INSIGHT_RUN[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (!userId) {
        setInsights([]);
        setRecentRuns([]);
        setPickerRuns([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);

        const [insightsRes, runsRes] = await Promise.all([
          supabase
            .from("ai_run_insights")
            .select(
              `
            *,
            runs (
              time_seconds,
              run_date,
              horses (name)
            )
          `,
            )
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(20),
          supabase
            .from("runs")
            .select(
              `
            id,
            time_seconds,
            run_date,
            status,
            horses (name)
          `,
            )
            .eq("user_id", userId)
            .eq("status", "complete")
            .order("run_date", { ascending: false })
            .limit(10),
        ]);

        if (insightsRes.error) {
          console.error("Error loading insights:", insightsRes.error);
        } else {
          setInsights((insightsRes.data as T_AI_RUN_INSIGHT[]) || []);
        }

        if (runsRes.error) {
          console.error("Error loading runs:", runsRes.error);
        } else {
          setRecentRuns((runsRes.data as T_AI_INSIGHT_RUN[]) || []);
        }
      } catch (e) {
        console.error("Error loading AI insights data:", e);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId],
  );

  const loadPickerRuns = useCallback(async () => {
    if (!userId) {
      setPickerRuns([]);
      return;
    }
    setPickerLoading(true);
    try {
      const { data, error } = await supabase
        .from("runs")
        .select(
          `
            id,
            time_seconds,
            run_date,
            status,
            horses (name)
          `,
        )
        .eq("user_id", userId)
        .eq("status", "complete")
        .order("run_date", { ascending: false })
        .limit(PICKER_RUNS_LIMIT);

      if (error) {
        console.error("Error loading runs for picker:", error);
        setPickerRuns([]);
        return;
      }
      setPickerRuns((data as T_AI_INSIGHT_RUN[]) || []);
    } catch (e) {
      console.error("Error loading runs for picker:", e);
      setPickerRuns([]);
    } finally {
      setPickerLoading(false);
    }
  }, [userId]);

  const requestAiAnalysis = useCallback(
    async (runId: string): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (!runId) {
        return { ok: false, message: "Please select a run to analyze" };
      }

      setGenerating(true);
      try {
        const apiUrl = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/ai-run-analysis`;
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) {
          return { ok: false, message: "Not authenticated" };
        }

        const response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ runId, run_id: runId }),
        });

        let result: { success?: boolean; error?: string };
        try {
          result = await response.json();
        } catch {
          return {
            ok: false,
            message:
              response.status === 404
                ? "AI analysis service is not available. Make sure the Edge Function is deployed."
                : `Request failed (${response.status}). The AI analysis service may be unavailable.`,
          };
        }

        if (!response.ok || !result.success) {
          return {
            ok: false,
            message: result.error || "Failed to generate analysis",
          };
        }

        await loadData(false);
        return { ok: true };
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Failed to generate AI analysis";
        return { ok: false, message: msg };
      } finally {
        setGenerating(false);
      }
    },
    [loadData],
  );

  return {
    insights,
    recentRuns,
    pickerRuns,
    pickerLoading,
    loading,
    refreshing,
    generating,
    loadData,
    loadPickerRuns,
    requestAiAnalysis,
  };
}
