import React, { useState } from "react";
import { Pressable, ScrollView, View, Alert } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Button, EmptyState, Loader, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import { useAnalysisReport, submitFaultFeedback } from "@/services/supabase/team-analysis";
import { faultLabel } from "@/constants/faultTaxonomy";
import type {
  CommonMistake,
  FaultTrendEntry,
  IssuePriority,
  RiderBreakdownEntry,
  SuggestedDrill,
  TopIssue,
} from "@/services/supabase/team-analysis";

const PRIORITY_COLOR: Record<IssuePriority, string> = {
  high: "#ef4444",
  medium: "#f59e0b",
  low: "#10b981",
};

/**
 * Banner asking coaches to help improve AI accuracy
 * Non-intrusive, dismissible, appears once per report
 */
const FeedbackBanner = ({ onDismiss }: { onDismiss: () => void }) => (
  <View className="bg-blue-50 border border-blue-200 rounded-2xl p-4 mb-4 gap-y-2">
    <View className="flex-row items-start gap-x-2">
      <Ionicons name="information-circle" size={20} color="#3b82f6" />
      <View className="flex-1">
        <Typography.SubHeading2 className="text-blue-900 mb-1">
          Help us improve AI accuracy
        </Typography.SubHeading2>
        <Typography.Body2 className="text-blue-800">
          See a fault that doesn&apos;t look right? Tap the thumbs down icon next to it. Your feedback helps us improve analysis for all coaches.
        </Typography.Body2>
      </View>
      <Pressable onPress={onDismiss} hitSlop={8}>
        <Ionicons name="close" size={20} color="#3b82f6" />
      </Pressable>
    </View>
  </View>
);

/**
 * How much of the squad each fault affects.
 *
 * Bars are scaled by riders affected rather than raw occurrences: a coach
 * decides where to spend Tuesday by how many riders share a problem, not by
 * how many times one rider repeated it.
 */
const MistakeBars = ({
  mistakes,
  ridersInBatch,
  trend,
  onFeedback,
}: {
  mistakes: CommonMistake[];
  ridersInBatch?: number;
  trend?: FaultTrendEntry[];
  onFeedback?: (faultCode: string, affectedRiders: number, occurrenceCount: number) => void;
}) => {
  const primary = useCSSVariable("--color-primary") as string;
  const accent = useCSSVariable("--color-accent") as string;
  const max = Math.max(1, ...mistakes.map((m) => m.affected_riders));
  const trendByCode = new Map((trend ?? []).map((t) => [t.category, t]));

  return (
    <View className="gap-y-3">
      {mistakes.map((m, i) => {
        const change = trendByCode.get(m.category)?.change ?? null;
        const changeColor =
          change === null || change === 0 ? "#9f9f9f" : change < 0 ? "#10b981" : "#ef4444";
        return (
          <View key={`${m.category}_${i}`} className="gap-y-1">
            <View className="flex-row items-center justify-between">
              <Typography.Body2
                className="text-primaryText flex-1"
                textProps={{ numberOfLines: 1 }}
              >
                {m.label || faultLabel(m.category)}
              </Typography.Body2>
              <View className="flex-row items-center gap-x-2">
                <Typography.Caption1 className="text-secondaryText">
                  {ridersInBatch
                    ? `${m.affected_riders} of ${ridersInBatch}`
                    : `${m.affected_riders} rider${m.affected_riders === 1 ? "" : "s"}`}
                  {` · ${m.frequency}×`}
                </Typography.Caption1>
                {onFeedback ? (
                  <Pressable
                    onPress={() => onFeedback(m.category, m.affected_riders, m.frequency)}
                    hitSlop={8}
                  >
                    <Ionicons name="thumbs-down-outline" size={16} color="#9f9f9f" />
                  </Pressable>
                ) : null}
              </View>
            </View>
            <View className="h-3 rounded-full bg-card-secondary overflow-hidden">
              <View
                className="h-3 rounded-full"
                style={{
                  width: `${Math.max(8, (m.affected_riders / max) * 100)}%`,
                  backgroundColor: i % 2 === 0 ? primary : accent,
                }}
              />
            </View>
            {change !== null ? (
              <Typography.Caption1 textProps={{ style: { color: changeColor } }}>
                {change === 0
                  ? "Same as last review"
                  : change < 0
                    ? `${Math.abs(change)} fewer than last review`
                    : `${change} more than last review`}
              </Typography.Caption1>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const ScoreBadge = ({ score }: { score: number }) => {
  const color = score >= 80 ? "#10b981" : score >= 60 ? "#f59e0b" : "#ef4444";
  return (
    <View
      className="px-3 py-1 rounded-full"
      style={{ backgroundColor: `${color}22` }}
    >
      <Typography.Caption1
        className="font-poppins-medium"
        textProps={{ style: { color } }}
      >
        {score}
      </Typography.Caption1>
    </View>
  );
};

const RiderCard = ({ rider }: { rider: RiderBreakdownEntry }) => {
  const topCategories = Array.from(
    new Set(rider.mistakes.map((m) => faultLabel(m.category))),
  ).slice(0, 3);
  return (
    <View className="bg-card rounded-2xl p-4 mb-3">
      <View className="flex-row items-center justify-between mb-1">
        <Typography.SubHeading2
          className="text-primaryText flex-1"
          textProps={{ numberOfLines: 1 }}
        >
          {rider.rider_name}
        </Typography.SubHeading2>
        <ScoreBadge score={rider.avg_score} />
      </View>
      <Typography.Caption1 className="text-secondaryText">
        {rider.videos} run{rider.videos === 1 ? "" : "s"} analyzed
      </Typography.Caption1>
      {topCategories.length > 0 ? (
        <View className="flex-row flex-wrap gap-2 mt-2">
          {topCategories.map((c) => (
            <View key={c} className="px-2 py-1 rounded-lg bg-card-secondary">
              <Typography.Caption1 className="text-secondaryText capitalize">
                {c}
              </Typography.Caption1>
            </View>
          ))}
        </View>
      ) : (
        <Typography.Caption1 className="text-success mt-2">
          No major issues flagged
        </Typography.Caption1>
      )}
    </View>
  );
};

const IssueRow = ({ issue }: { issue: TopIssue }) => {
  const color = PRIORITY_COLOR[issue.priority] || "#9f9f9f";
  return (
    <View className="flex-row gap-x-3 mb-3">
      <View className="w-2 h-2 rounded-full mt-2" style={{ backgroundColor: color }} />
      <View className="flex-1">
        <Typography.Body1 className="text-primaryText capitalize">
          {issue.title}
        </Typography.Body1>
        <Typography.Body2 className="text-secondaryText">
          {issue.detail}
        </Typography.Body2>
      </View>
    </View>
  );
};

const DrillCard = ({ drill }: { drill: SuggestedDrill }) => (
  <View className="bg-card rounded-2xl p-4 mb-3">
    <View className="flex-row items-center gap-x-2 mb-1">
      <Ionicons name="fitness" size={18} color="#52b2cf" />
      <Typography.SubHeading2 className="text-primaryText flex-1">
        {drill.name}
      </Typography.SubHeading2>
    </View>
    {drill.targets ? (
      <Typography.Caption1 className="text-primary mb-1">
        Targets: {drill.targets}
      </Typography.Caption1>
    ) : null}
    <Typography.Body2 className="text-secondaryText">
      {drill.description}
    </Typography.Body2>
  </View>
);

const SectionTitle = ({ title }: { title: string }) => (
  <Typography.SubHeading1 className="text-primaryText mt-6 mb-3">
    {title}
  </Typography.SubHeading1>
);

const TeamReportScreen = () => {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ batchId?: string | string[] }>();
  const batchId =
    typeof params.batchId === "string"
      ? params.batchId
      : Array.isArray(params.batchId)
        ? params.batchId[0]
        : undefined;

  const { report, videos, loading, generating, error, generate } =
    useAnalysisReport(batchId);

  const riders = report?.rider_breakdown?.riders ?? [];
  const teamAvg = report?.rider_breakdown?.team_avg_score ?? 0;
  const summary = report?.rider_breakdown?.summary;
  
  const [showFeedbackBanner, setShowFeedbackBanner] = useState(true);

  const handleFaultFeedback = async (
    faultCode: string,
    affectedRiders: number,
    occurrenceCount: number
  ) => {
    if (!batchId || !report?.team_id) return;

    Alert.alert(
      "Flag this fault?",
      "Does this fault detection seem incorrect?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes, it's wrong",
          onPress: async () => {
            const result = await submitFaultFeedback({
              teamId: report.team_id!,
              batchId,
              faultCode,
              feedbackType: "disagree",
              aiPrevalenceCount: affectedRiders,
              aiOccurrenceCount: occurrenceCount,
              taxonomyVersion: 1, // matches FAULT_TAXONOMY_VERSION in src/constants/faultTaxonomy.ts
            });

            if (result.success) {
              Alert.alert(
                "Thank you!",
                "Your feedback helps us improve AI accuracy for all coaches."
              );
            } else {
              Alert.alert("Error", result.error || "Failed to submit feedback");
            }
          },
        },
      ]
    );
  };

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">
            Team report
          </Typography.Heading3>
          {report?.team_id ? (
            <Pressable
              onPress={() =>
                router.push(
                  `/team-analysis/compare?teamId=${report.team_id}&batchId=${batchId}` as never,
                )
              }
              hitSlop={10}
              accessibilityLabel="Compare riders or runs"
            >
              <Ionicons name="git-compare-outline" size={24} color="#000" />
            </Pressable>
          ) : (
            <View style={{ width: 26 }} />
          )}
        </View>

        {loading ? (
          <Loader message="Loading report..." />
        ) : error ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error}
          />
        ) : !report ? (
          <View className="flex-1">
            <EmptyState
              icon={<Ionicons name="document-text-outline" size={48} color="#9f9f9f" />}
              message="No report yet. Generate a team report once runs have been analyzed."
            />
            <View className="px-5">
              <Button
                title="Generate report"
                onPress={() => generate()}
                loading={generating}
              />
            </View>
          </View>
        ) : (
          <ScrollView className="flex-1 px-5" contentContainerClassName="pb-12">
            {/* Team score summary */}
            <View className="bg-card rounded-3xl p-5 items-center gap-y-2">
              <Typography.Caption1 className="text-secondaryText">
                Team average score
              </Typography.Caption1>
              <Typography.Heading1 className="text-primary">
                {teamAvg}
              </Typography.Heading1>
              {summary ? (
                <Typography.Body2 className="text-secondaryText text-center">
                  {summary}
                </Typography.Body2>
              ) : null}
            </View>

            {/* Feedback banner */}
            {showFeedbackBanner && (
              <View className="mt-4">
                <FeedbackBanner onDismiss={() => setShowFeedbackBanner(false)} />
              </View>
            )}

            {/* Common mistakes chart */}
            {report.common_mistakes.length > 0 ? (
              <>
                <SectionTitle title="Common mistakes" />
                <View className="bg-card rounded-3xl p-4">
                  <MistakeBars
                    mistakes={report.common_mistakes}
                    ridersInBatch={report.rider_breakdown?.riders_in_batch}
                    trend={report.rider_breakdown?.trend}
                    onFeedback={handleFaultFeedback}
                  />
                </View>
              </>
            ) : null}

            {/* Top issues */}
            {report.top_issues.length > 0 ? (
              <>
                <SectionTitle title="Top issues to fix" />
                <View className="bg-card rounded-3xl p-4">
                  {report.top_issues.map((issue, i) => (
                    <IssueRow key={i} issue={issue} />
                  ))}
                </View>
              </>
            ) : null}

            {videos.length > 0 ? (
              <>
                <SectionTitle title="Runs" />
                {videos.map((video) => (
                  <Pressable
                    key={video.id}
                    onPress={() =>
                      router.push(`/team-analysis/run?videoId=${video.id}` as never)
                    }
                    className="bg-card rounded-2xl p-4 mb-3 flex-row items-center gap-x-3"
                  >
                    <Ionicons name="play-circle-outline" size={22} color="#52b2cf" />
                    <View className="flex-1">
                      <Typography.Body1 className="text-primaryText">
                        {video.rider_name || "Rider"}
                      </Typography.Body1>
                      <Typography.Caption1 className="text-secondaryText">
                        {[video.horse_name, video.event_type].filter(Boolean).join(" · ") ||
                          video.status}
                      </Typography.Caption1>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color="#9f9f9f" />
                  </Pressable>
                ))}
              </>
            ) : null}

            {/* Rider breakdown */}
            {riders.length > 0 ? (
              <>
                <SectionTitle title="Rider breakdown" />
                {riders.map((r, i) => (
                  <RiderCard key={r.rider_id || `rider_${i}`} rider={r} />
                ))}
              </>
            ) : null}

            {/* Suggested drills */}
            {report.suggested_drills.length > 0 ? (
              <>
                <SectionTitle title="Suggested drills" />
                {report.suggested_drills.map((d, i) => (
                  <DrillCard key={`${d.name}_${i}`} drill={d} />
                ))}
              </>
            ) : null}

            <View className="mt-6">
              <Button
                title="Regenerate report"
                variant="outlined"
                onPress={() => generate()}
                loading={generating}
              />
            </View>
          </ScrollView>
        )}
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default TeamReportScreen;
