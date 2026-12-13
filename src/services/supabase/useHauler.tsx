import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_HAULER_ROW } from "./haulingTypes";

export const useHauler = (haulerId?: string | null) => {
  const [hauler, setHauler] = useState<T_HAULER_ROW | null>(null);
  const [loading, setLoading] = useState(() => Boolean(haulerId));
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!haulerId) {
      setHauler(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data, error: qError } = await supabase
        .from("haulers")
        .select("*")
        .eq("id", haulerId)
        .maybeSingle();

      if (qError) throw qError;
      if (!data) {
        setHauler(null);
        setError("Hauler not found.");
        return;
      }
      setHauler(data as T_HAULER_ROW);
    } catch (e: unknown) {
      setHauler(null);
      setError(
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Failed to load hauler.",
      );
    } finally {
      setLoading(false);
    }
  }, [haulerId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { hauler, loading, error, refresh };
};
