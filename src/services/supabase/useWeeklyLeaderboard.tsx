import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_LEADERBOARD_ROW = {
  user_id: string;
  name: string | null;
  avatar_url: string | null;
  total_points: number;
  rank: number;
};

/**
 * Loads the weekly leaderboard via the get_weekly_leaderboard RPC
 * (migration 090) and surfaces the current user's own row/rank.
 */
export const useWeeklyLeaderboard = () => {
  const { profile } = useAuth();
  const [rows, setRows] = useState<T_LEADERBOARD_ROW[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data, error: rpcError } = await supabase.rpc(
        "get_weekly_leaderboard",
        { p_limit: 50 },
      );
      if (rpcError) throw rpcError;
      setRows((data ?? []) as T_LEADERBOARD_ROW[]);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load leaderboard");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const myRow = profile?.id
    ? rows.find((r) => r.user_id === profile.id) ?? null
    : null;

  return { rows, myRow, loading, error, reload: load };
};
