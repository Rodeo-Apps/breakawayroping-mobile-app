import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_TRAINING_STREAK = {
  currentStreak: number;
  longestStreak: number;
  lastTrainingDate: string | null;
  /** True when the user has already logged a run today (streak is "active"). */
  trainedToday: boolean;
};

const EMPTY_STREAK: T_TRAINING_STREAK = {
  currentStreak: 0,
  longestStreak: 0,
  lastTrainingDate: null,
  trainedToday: false,
};

const isSameUtcDay = (dateStr: string | null) => {
  if (!dateStr) return false;
  const today = new Date().toISOString().slice(0, 10);
  return dateStr.slice(0, 10) === today;
};

export const useTrainingStreak = (userId?: string) => {
  const { profile } = useAuth();
  const targetUserId = userId ?? profile?.id;
  const [streak, setStreak] = useState<T_TRAINING_STREAK>(EMPTY_STREAK);
  const [loading, setLoading] = useState(false);

  const loadStreak = useCallback(async () => {
    if (!targetUserId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("user_streaks")
        .select("current_streak, longest_streak, last_training_date")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        setStreak(EMPTY_STREAK);
        return;
      }

      setStreak({
        currentStreak: data.current_streak ?? 0,
        longestStreak: data.longest_streak ?? 0,
        lastTrainingDate: data.last_training_date ?? null,
        trainedToday: isSameUtcDay(data.last_training_date ?? null),
      });
    } catch (err) {
      console.error("Error loading training streak:", err);
      setStreak(EMPTY_STREAK);
    } finally {
      setLoading(false);
    }
  }, [targetUserId]);

  useEffect(() => {
    void loadStreak();
  }, [loadStreak]);

  return { streak, loading, refreshStreak: loadStreak };
};
