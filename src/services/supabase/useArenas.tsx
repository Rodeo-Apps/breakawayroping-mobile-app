import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_ARENA_ROW } from "./arenaTypes";

export function useArenas() {
  const [arenas, setArenas] = useState<T_ARENA_ROW[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from("arenas")
        .select("*")
        .eq("is_active", true)
        .order("rating", { ascending: false });

      if (error) throw error;
      setArenas((data as T_ARENA_ROW[]) || []);
    } catch (e) {
      console.error("Error loading arenas:", e);
      setArenas([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const insertArena = useCallback(async (payload: Record<string, unknown>) => {
    const { error } = await supabase.from("arenas").insert(payload as never);
    if (error) throw error;
  }, []);

  const updateArena = useCallback(
    async (id: string, payload: Record<string, unknown>) => {
      const { error } = await supabase
        .from("arenas")
        .update(payload as never)
        .eq("id", id);
      if (error) throw error;
    },
    [],
  );

  const deleteArena = useCallback(async (id: string) => {
    const { error } = await supabase.from("arenas").delete().eq("id", id);
    if (error) throw error;
  }, []);

  return {
    arenas,
    setArenas,
    loading,
    refresh,
    insertArena,
    updateArena,
    deleteArena,
  };
}
