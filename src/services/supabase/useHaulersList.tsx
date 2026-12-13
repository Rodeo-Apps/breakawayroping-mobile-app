import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_HAULER_ROW } from "./haulingTypes";

type T_SORT = "rating" | "price";

export const useHaulersList = (sortBy: T_SORT = "rating") => {
  const [haulers, setHaulers] = useState<T_HAULER_ROW[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const { data, error: qError } = await supabase
        .from("haulers")
        .select("*")
        .eq("is_active", true)
        .order(sortBy === "rating" ? "average_rating" : "price_range", {
          ascending: sortBy !== "rating",
        });

      if (qError) throw qError;
      setHaulers((data ?? []) as T_HAULER_ROW[]);
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message: string }).message)
          : "Failed to load haulers.";
      setError(msg);
      setHaulers([]);
    } finally {
      setLoading(false);
    }
  }, [sortBy]);

  return { haulers, loading, error, refresh };
};
