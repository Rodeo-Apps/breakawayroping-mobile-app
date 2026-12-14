import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { getBatchVideosWithResults } from "./analysisService";
import { getBatch } from "./videoService";
import type { TeamVideoBatch, TeamVideoWithResult } from "./types";
import { useLoadEffect } from "@/hooks/useLoadEffect";

/**
 * Tracks a video batch's processing progress in (near) real time.
 *
 * Subscribes to postgres_changes on the batch row + its videos, and also polls
 * on an interval as a resilient fallback (realtime can be flaky on mobile).
 */
export const useVideoBatch = (batchId?: string, options?: { pollMs?: number }) => {
  const pollMs = options?.pollMs ?? 4000;
  const [batch, setBatch] = useState<TeamVideoBatch | null>(null);
  const [videos, setVideos] = useState<TeamVideoWithResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const reload = useCallback(async () => {
    if (!batchId) {
      setLoading(false);
      return;
    }
    try {
      const [b, v] = await Promise.all([
        getBatch(batchId),
        getBatchVideosWithResults(batchId),
      ]);
      setBatch(b);
      setVideos(v);
      setError(null);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load batch");
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  // Initial load + realtime subscription + polling fallback.
  useLoadEffect(reload);

  useEffect(() => {
    if (!batchId) return;

    const channel = supabase
      .channel(`team_batch_${batchId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "team_video_batches",
          filter: `id=eq.${batchId}`,
        },
        () => void reload(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "team_videos",
          filter: `batch_id=eq.${batchId}`,
        },
        () => void reload(),
      )
      .subscribe();

    pollRef.current = setInterval(() => {
      void reload();
    }, pollMs);

    return () => {
      channel.unsubscribe();
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [batchId, pollMs, reload]);

  // Stop polling once the batch reaches a terminal state.
  useEffect(() => {
    if (!batch) return;
    if (batch.status === "completed" || batch.status === "failed") {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }
  }, [batch?.status, batch]);

  const total = batch?.total_videos ?? videos.length;
  const processed =
    batch?.processed_videos ??
    videos.filter((v) => v.status === "completed" || v.status === "failed").length;
  const progress = total > 0 ? Math.min(1, processed / total) : 0;
  const videosTerminal =
    videos.length > 0 &&
    videos.every((v) => v.status === "completed" || v.status === "failed");
  const isComplete =
    videosTerminal || batch?.status === "completed" || batch?.status === "failed";
  const hasCompleted = videos.some((v) => v.status === "completed");

  return {
    batch,
    videos,
    loading,
    error,
    reload,
    total,
    processed,
    progress,
    isComplete,
    hasCompleted,
  };
};
