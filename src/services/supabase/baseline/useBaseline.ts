import { useCallback, useEffect, useState } from "react";
import {
  createBaseline,
  getActiveBaseline,
  listBaselines,
} from "./baselineService";
import type {
  BaselineProgress,
  CreateBaselineInput,
  HorseRiderBaseline,
} from "./types";

/** Every baseline this rider has captured, newest first. */
export const useBaselines = () => {
  const [baselines, setBaselines] = useState<HorseRiderBaseline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBaselines(await listBaselines());
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Could not load baselines");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { baselines, loading, error, reload };
};

/** The baseline a run should be measured against, if there is one. */
export const useActiveBaseline = (horseId?: string | null) => {
  const [baseline, setBaseline] = useState<HorseRiderBaseline | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setBaseline(await getActiveBaseline(horseId ?? null));
    } catch {
      setBaseline(null);
    } finally {
      setLoading(false);
    }
  }, [horseId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { baseline, loading, reload };
};

/**
 * Drives one capture. Extraction, upload and analysis take a while, so the
 * phase is exposed rather than a single spinner — a rider who cannot see
 * progress assumes it has hung and kills the app mid-upload.
 */
export const useBaselineCapture = () => {
  const [progress, setProgress] = useState<BaselineProgress | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HorseRiderBaseline | null>(null);

  const capture = useCallback(async (input: CreateBaselineInput) => {
    setSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const baseline = await createBaseline(input, setProgress);
      setResult(baseline);
      return baseline;
    } catch (e: any) {
      const message =
        typeof e?.message === "string" ? e.message : "Could not capture the baseline";
      setError(message);
      throw e;
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  }, []);

  return { capture, submitting, progress, error, result };
};
