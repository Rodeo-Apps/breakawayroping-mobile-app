import { useCallback, useEffect, useState } from "react";
import {
  generateTeamReport,
  getBatchVideosWithResults,
  getTeamReport,
  listTeamReports,
} from "./analysisService";
import type {
  TeamAnalysisReport,
  TeamVideoWithResult,
} from "./types";

/**
 * Loads (and can generate) the aggregated team report for a batch, plus the
 * per-rider video results that back it.
 */
export const useAnalysisReport = (batchId?: string) => {
  const [report, setReport] = useState<TeamAnalysisReport | null>(null);
  const [videos, setVideos] = useState<TeamVideoWithResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!batchId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [r, v] = await Promise.all([
        getTeamReport(batchId),
        getBatchVideosWithResults(batchId),
      ]);
      setReport(r);
      setVideos(v);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load report");
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const generate = useCallback(async () => {
    if (!batchId) return null;
    setGenerating(true);
    setError(null);
    try {
      const r = await generateTeamReport(batchId);
      setReport(r);
      await reload();
      return r;
    } catch (e: any) {
      setError(
        typeof e?.message === "string" ? e.message : "Failed to generate report",
      );
      throw e;
    } finally {
      setGenerating(false);
    }
  }, [batchId, reload]);

  return { report, videos, loading, generating, error, reload, generate };
};

/** Loads the history of generated reports for a team. */
export const useTeamReports = (teamId?: string) => {
  const [reports, setReports] = useState<TeamAnalysisReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!teamId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await listTeamReports(teamId);
      setReports(data);
    } catch (e: any) {
      setError(
        typeof e?.message === "string" ? e.message : "Failed to load reports",
      );
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { reports, loading, error, reload };
};
