import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Button, EmptyState, Loader, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { showAlert } from "@/utils/toast";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import {
  generateTeamReport,
  resumeTeamVideoAnalysis,
  useVideoBatch,
} from "@/services/supabase/team-analysis";
import type { TeamVideoWithResult } from "@/services/supabase/team-analysis";

const STATUS_ICON: Record<
  string,
  { name: keyof typeof Ionicons.glyphMap; color: string }
> = {
  pending: { name: "time-outline", color: "#9f9f9f" },
  processing: { name: "sync", color: "#52b2cf" },
  completed: { name: "checkmark-circle", color: "#10b981" },
  failed: { name: "close-circle", color: "#ef4444" },
};

const VideoStatusRow = ({ video }: { video: TeamVideoWithResult }) => {
  const icon = STATUS_ICON[video.status] || STATUS_ICON.pending;
  return (
    <View className="bg-card rounded-2xl p-4 mb-3 flex-row items-center gap-x-3">
      <Ionicons name={icon.name} size={22} color={icon.color} />
      <View className="flex-1">
        <Typography.Body1 className="text-primaryText" textProps={{ numberOfLines: 1 }}>
          {video.rider_name || "Unassigned rider"}
        </Typography.Body1>
        <Typography.Caption1 className="text-secondaryText">
          {[video.horse_name, video.event_type].filter(Boolean).join(" · ") ||
            "No tags"}
        </Typography.Caption1>
      </View>
      <Typography.Caption1 textProps={{ style: { color: icon.color } }}>
        {video.status}
      </Typography.Caption1>
    </View>
  );
};

const ProcessingStatusScreen = () => {
  const { profile } = useAuth();
  const primary = useCSSVariable("--color-primary") as string;
  const params = useLocalSearchParams<{ batchId?: string | string[] }>();
  const batchId =
    typeof params.batchId === "string"
      ? params.batchId
      : Array.isArray(params.batchId)
        ? params.batchId[0]
        : undefined;

  const { batch, videos, loading, error, total, processed, progress, isComplete, hasCompleted, reload } =
    useVideoBatch(batchId);

  const [generating, setGenerating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const queued = useRef(false);

  useEffect(() => {
    queued.current = false;
  }, [batchId]);

  useEffect(() => {
    if (loading || !batchId || queued.current) return;
    const pending = videos.filter((v) => v.status === "pending");
    if (pending.length === 0) return;
    queued.current = true;
    let cancelled = false;
    void (async () => {
      for (const video of pending) {
        if (cancelled) return;
        try {
          await resumeTeamVideoAnalysis(video.id);
        } catch (err) {
          console.warn("Team video analysis failed:", err);
        }
      }
      if (!cancelled) await reload();
    })();
    return () => {
      cancelled = true;
    };
    // Start once per visit. Coming back resets via the batch effect above only
    // when the batch changes; a remount creates a fresh ref and resumes pending.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, batchId]);

  const onViewReport = async () => {
    if (!batchId) return;
    setGenerating(true);
    try {
      // Ensure a report exists (idempotent upsert) before navigating.
      await generateTeamReport(batchId);
      router.replace(`/team-analysis/report?batchId=${batchId}` as never);
    } catch (e: any) {
      showAlert(e?.message || "Could not generate report", "error");
    } finally {
      setGenerating(false);
    }
  };

  const failed = videos.filter((v) => v.status === "failed");

  const onRetryFailed = async () => {
    if (failed.length === 0) return;
    setRetrying(true);
    try {
      for (const video of failed) {
        await resumeTeamVideoAnalysis(video.id);
      }
      await reload();
    } catch (e: any) {
      showAlert(e?.message || "Could not retry those runs", "error");
    } finally {
      setRetrying(false);
    }
  };

  const pct = Math.round(progress * 100);

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">
            Processing
          </Typography.Heading3>
          <View style={{ width: 26 }} />
        </View>

        {loading ? (
          <Loader message="Loading status..." />
        ) : error ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error}
          />
        ) : (
          <ScrollView className="flex-1 px-5" contentContainerClassName="pb-28">
            <View className="bg-card rounded-3xl p-5 mb-5 items-center gap-y-3">
              <Typography.SubHeading1 className="text-primaryText text-center">
                {batch?.batch_name || "Team review"}
              </Typography.SubHeading1>

              {/* Progress bar */}
              <View className="w-full h-3 rounded-full bg-card-secondary overflow-hidden mt-1">
                <View
                  className="h-3 rounded-full"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: isComplete ? "#10b981" : primary,
                  }}
                />
              </View>
              <Typography.Body2 className="text-secondaryText">
                {processed}/{total} runs analyzed ({pct}%)
              </Typography.Body2>

              {!isComplete ? (
                <View className="items-center gap-y-2 mt-1">
                  <View className="flex-row items-center gap-x-2">
                    <Ionicons name="sync" size={16} color={primary} />
                    <Typography.Body2 className="text-primary">
                      Analyzing runs with AI...
                    </Typography.Body2>
                  </View>
                  <Typography.Caption1 className="text-secondaryText text-center">
                    Stay on this screen while it works. If you leave, come back and the runs that already uploaded will continue. For 20 videos this can take 10 to 20 minutes.
                  </Typography.Caption1>
                </View>
              ) : batch?.status === "failed" || failed.length > 0 ? (
                <Typography.Body2 className="text-danger">
                  Some runs could not be analyzed.
                </Typography.Body2>
              ) : (
                <Typography.Body2 className="text-success">
                  Analysis complete!
                </Typography.Body2>
              )}
            </View>

            <Typography.SubHeading1 className="text-primaryText mb-3">
              Runs
            </Typography.SubHeading1>
            {videos.map((v) => (
              <VideoStatusRow key={v.id} video={v} />
            ))}
          </ScrollView>
        )}

        {!error && (isComplete || failed.length > 0) ? (
          <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-3 bg-background gap-y-3">
            {failed.length > 0 ? (
              <Button
                title="Retry failed"
                variant="outlined"
                onPress={() => {
                  void onRetryFailed();
                }}
                loading={retrying}
              />
            ) : null}
            {hasCompleted ? (
              <Button
                title="View team report"
                onPress={onViewReport}
                loading={generating}
              />
            ) : null}
          </View>
        ) : null}
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default ProcessingStatusScreen;
