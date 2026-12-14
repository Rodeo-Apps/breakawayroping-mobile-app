import { useCallback, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useLoadEffect } from '@/hooks/useLoadEffect';

export type T_REPORT_REASON_ROW = {
  reason_key: string;
  label: string;
  display_order: number;
};

export const useReportReasonOptions = () => {
  const [rows, setRows] = useState<T_REPORT_REASON_ROW[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data, error: qError } = await supabase
        .from("report_reason_options")
        .select("reason_key, label, display_order")
        .eq("is_active", true)
        .order("display_order", { ascending: true });
      if (qError) throw qError;
      setRows((data as T_REPORT_REASON_ROW[]) || []);
    } catch (e: any) {
      setRows([]);
      setError(
        typeof e?.message === "string"
          ? e.message
          : "Could not load report reasons.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useLoadEffect(load);

  const dropdownOptions = useMemo(
    () => rows.map((r) => ({ value: r.reason_key, label: r.label })),
    [rows],
  );

  return { dropdownOptions, loading, error, refresh: load };
};
