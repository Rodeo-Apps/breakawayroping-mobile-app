import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_DAILY_CHALLENGE = {
  id: string;
  title: string;
  description: string | null;
  points: number;
  challenge_date: string;
};

const todayISODate = () => new Date().toISOString().slice(0, 10);

/**
 * Loads today's daily challenge (migration 089) and tracks whether the current
 * user has completed it. Exposes a `complete` action that records a completion.
 */
export const useDailyChallenge = () => {
  const { profile } = useAuth();
  const [challenge, setChallenge] = useState<T_DAILY_CHALLENGE | null>(null);
  const [completed, setCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const { data: row, error: challengeError } = await supabase
        .from("daily_challenges")
        .select("id, title, description, points, challenge_date")
        .eq("challenge_date", todayISODate())
        .maybeSingle();

      if (challengeError) throw challengeError;

      const current = (row as T_DAILY_CHALLENGE | null) ?? null;
      setChallenge(current);

      if (current && profile?.id) {
        const { data: completion } = await supabase
          .from("user_challenge_completions")
          .select("id")
          .eq("user_id", profile.id)
          .eq("challenge_id", current.id)
          .maybeSingle();
        setCompleted(!!completion);
      } else {
        setCompleted(false);
      }
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load challenge");
      setChallenge(null);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const complete = useCallback(async () => {
    if (!challenge || !profile?.id || completed) return;
    try {
      setSubmitting(true);
      const { error: insertError } = await supabase
        .from("user_challenge_completions")
        .insert({ user_id: profile.id, challenge_id: challenge.id });
      // Ignore unique-violation (already completed elsewhere).
      if (insertError && insertError.code !== "23505") throw insertError;
      setCompleted(true);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Could not complete challenge");
    } finally {
      setSubmitting(false);
    }
  }, [challenge, profile?.id, completed]);

  return { challenge, completed, loading, submitting, error, complete, reload: load };
};
