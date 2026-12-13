import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";

export function useFanPageSettings(userId: string | undefined) {
  const [fanPageEnabled, setFanPageEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!userId) {
      setFanPageEnabled(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("fan_page_enabled")
        .eq("id", userId)
        .maybeSingle();

      if (error) throw error;
      setFanPageEnabled(!!data?.fan_page_enabled);
    } catch (e) {
      console.error("Error loading fan page settings:", e);
      setFanPageEnabled(false);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const setEnabled = useCallback(async (value: boolean) => {
    if (!userId) throw new Error("Not signed in");
    const { error } = await supabase
      .from("profiles")
      .update({ fan_page_enabled: value })
      .eq("id", userId);
    if (error) throw error;
    setFanPageEnabled(value);
  }, [userId]);

  return {
    fanPageEnabled,
    loading,
    refresh,
    setEnabled,
  };
}
