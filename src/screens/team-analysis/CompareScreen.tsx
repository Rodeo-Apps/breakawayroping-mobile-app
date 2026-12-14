import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Dropdown, EmptyState, Loader, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { faultLabel } from "@/constants/faultTaxonomy";
import { buildPerformanceDiff } from "@/utils/performanceDiff";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import {
  getBatchVideosWithResults,
  listTeamVideosWithResults,
} from "@/services/supabase/team-analysis";
import type { TeamVideoWithResult } from "@/services/supabase/team-analysis";

type Mode = "riders" | "runs";

function faultsFor(videos: TeamVideoWithResult[]) {
  return videos.flatMap((video) =>
    (video.result?.mistakes_identified ?? []).map((mistake) => mistake.category),
  );
}

function avgScore(videos: TeamVideoWithResult[]) {
  const scores = videos
    .map((video) => video.result?.analysis_data?.overall_score)
    .filter((score): score is number => typeof score === "number");
  if (scores.length === 0) return null;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

const DiffList = ({ title, codes }: { title: string; codes: string[] }) => (
  <View className="gap-y-2">
    <Typography.SubHeading2 className="text-primaryText">{title}</Typography.SubHeading2>
    {codes.length === 0 ? (
      <Typography.Body2 className="text-secondaryText">None</Typography.Body2>
    ) : (
      codes.map((code) => (
        <Typography.Body2 key={code} className="text-secondaryText">
          {faultLabel(code)}
        </Typography.Body2>
      ))
    )}
  </View>
);

const CompareScreen = () => {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{
    teamId?: string | string[];
    batchId?: string | string[];
  }>();
  const teamId =
    typeof params.teamId === "string"
      ? params.teamId
      : Array.isArray(params.teamId)
        ? params.teamId[0]
        : undefined;
  const batchId =
    typeof params.batchId === "string"
      ? params.batchId
      : Array.isArray(params.batchId)
        ? params.batchId[0]
        : undefined;

  const [mode, setMode] = useState<Mode>("riders");
  const [videos, setVideos] = useState<TeamVideoWithResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leftId, setLeftId] = useState<string | null>(null);
  const [rightId, setRightId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = batchId
          ? await getBatchVideosWithResults(batchId)
          : teamId
            ? await listTeamVideosWithResults(teamId)
            : [];
        if (!cancelled) setVideos(rows.filter((row) => row.status === "completed" || row.result));
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Could not load runs");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [batchId, teamId]);

  const riderOptions = useMemo(() => {
    const byRider = new Map<string, string>();
    for (const video of videos) {
      if (!video.rider_id) continue;
      byRider.set(video.rider_id, video.rider_name || "Rider");
    }
    return [...byRider.entries()].map(([value, label]) => ({ value, label }));
  }, [videos]);

  const runOptions = useMemo(
    () =>
      videos.map((video, index) => ({
        value: video.id,
        label: [
          video.rider_name || "Rider",
          video.horse_name,
          video.event_type,
        ]
          .filter(Boolean)
          .join(" · ") || `Run ${index + 1}`,
      })),
    [videos],
  );

  const options = mode === "riders" ? riderOptions : runOptions;

  const diff = useMemo(() => {
    if (!leftId || !rightId || leftId === rightId) return null;
    const leftVideos =
      mode === "riders"
        ? videos.filter((video) => video.rider_id === leftId)
        : videos.filter((video) => video.id === leftId);
    const rightVideos =
      mode === "riders"
        ? videos.filter((video) => video.rider_id === rightId)
        : videos.filter((video) => video.id === rightId);
    return buildPerformanceDiff({
      score1: avgScore(leftVideos),
      score2: avgScore(rightVideos),
      faults1: faultsFor(leftVideos),
      faults2: faultsFor(rightVideos),
    });
  }, [leftId, rightId, mode, videos]);

  const leftLabel = options.find((option) => option.value === leftId)?.label ?? "First";
  const rightLabel = options.find((option) => option.value === rightId)?.label ?? "Second";

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">Compare</Typography.Heading3>
          <View style={{ width: 26 }} />
        </View>

        {loading ? (
          <Loader message="Loading runs..." />
        ) : error ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error}
          />
        ) : (
          <ScrollView className="flex-1 px-5" contentContainerClassName="pb-12 gap-y-4">
            <View className="flex-row gap-x-3">
              {(["riders", "runs"] as const).map((item) => (
                <Pressable
                  key={item}
                  onPress={() => {
                    setMode(item);
                    setLeftId(null);
                    setRightId(null);
                  }}
                  className={`flex-1 py-3 rounded-2xl items-center ${
                    mode === item ? "bg-primary" : "bg-card"
                  }`}
                >
                  <Typography.SubHeading2
                    className={mode === item ? "text-white" : "text-primaryText"}
                  >
                    {item === "riders" ? "Riders" : "Runs"}
                  </Typography.SubHeading2>
                </Pressable>
              ))}
            </View>

            {options.length < 2 ? (
              <EmptyState
                icon={<Ionicons name="git-compare-outline" size={40} color="#9f9f9f" />}
                message={
                  mode === "riders"
                    ? "Tag at least two riders in a review before comparing them."
                    : "Analyze at least two runs before comparing them."
                }
              />
            ) : (
              <>
                <Dropdown
                  label={mode === "riders" ? "First rider" : "First run"}
                  placeholder="Choose"
                  value={leftId ?? undefined}
                  options={options}
                  onChangeValue={(value) =>
                    setLeftId(typeof value === "string" ? value : null)
                  }
                />
                <Dropdown
                  label={mode === "riders" ? "Second rider" : "Second run"}
                  placeholder="Choose"
                  value={rightId ?? undefined}
                  options={options.filter((option) => option.value !== leftId)}
                  onChangeValue={(value) =>
                    setRightId(typeof value === "string" ? value : null)
                  }
                />

                {diff ? (
                  <View className="bg-card rounded-3xl p-4 gap-y-4">
                    <View className="flex-row justify-between">
                      <View className="flex-1">
                        <Typography.Caption1 className="text-secondaryText">
                          {leftLabel}
                        </Typography.Caption1>
                        <Typography.Heading2 className="text-primary">
                          {diff.score_1 ?? "—"}
                        </Typography.Heading2>
                      </View>
                      <View className="flex-1 items-end">
                        <Typography.Caption1 className="text-secondaryText">
                          {rightLabel}
                        </Typography.Caption1>
                        <Typography.Heading2 className="text-primary">
                          {diff.score_2 ?? "—"}
                        </Typography.Heading2>
                      </View>
                    </View>
                    <Typography.Body2 className="text-secondaryText">
                      {diff.score_delta === null
                        ? "Scores were not available for both."
                        : diff.score_delta === 0
                          ? "Scores match."
                          : diff.score_delta > 0
                            ? `${rightLabel} scores ${diff.score_delta} higher.`
                            : `${leftLabel} scores ${Math.abs(diff.score_delta)} higher.`}
                    </Typography.Body2>
                    <DiffList title="Shared faults" codes={diff.shared_faults} />
                    <DiffList title={`Only ${leftLabel}`} codes={diff.faults_only_in_1} />
                    <DiffList title={`Only ${rightLabel}`} codes={diff.faults_only_in_2} />
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        )}
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default CompareScreen;
