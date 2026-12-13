import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { T_NUTRITION_LOG } from "./nutritionTypes";

export type T_NUTRITION_TAB = "rider" | "horse";

export function useNutritionLogs(
  profileId: string | undefined,
  selectedDate: string,
  tab: T_NUTRITION_TAB,
) {
  const [logs, setLogs] = useState<T_NUTRITION_LOG[]>([]);
  const [loading, setLoading] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!profileId) {
      setLogs([]);
      return;
    }
    setLoading(true);
    try {
      const table =
        tab === "rider" ? "rider_nutrition_logs" : "horse_nutrition_logs";
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .eq("user_id", profileId)
        .eq("log_date", selectedDate)
        .order("log_time", { ascending: false });

      if (error) throw error;
      setLogs((data as T_NUTRITION_LOG[]) || []);
    } catch (e) {
      console.error("Error loading nutrition logs:", e);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [profileId, selectedDate, tab]);

  const insertLog = useCallback(
    async (payload: {
      item_name: string;
      meal_type: string;
      calories: number;
      protein_grams: number;
      carbs_grams: number;
      fat_grams: number;
    }) => {
      if (!profileId) throw new Error("Not signed in");

      const table =
        tab === "rider" ? "rider_nutrition_logs" : "horse_nutrition_logs";
      const logData: Record<string, unknown> = {
        user_id: profileId,
        log_date: selectedDate,
        meal_type: payload.meal_type,
        calories: payload.calories,
        protein_grams: payload.protein_grams,
        carbs_grams: payload.carbs_grams,
        fat_grams: payload.fat_grams,
      };

      if (tab === "rider") {
        logData.food_name = payload.item_name;
      } else {
        logData.item_name = payload.item_name;
        logData.horse_name = "My Horse";
      }

      const { error } = await supabase.from(table).insert(logData);
      if (error) throw error;
      await loadLogs();
    },
    [profileId, selectedDate, tab, loadLogs],
  );

  return { logs, loading, loadLogs, insertLog };
}
