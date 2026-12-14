import React, { useCallback, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { EmptyState, Loader, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import {
  getTeamFaultTrend,
  toFaultTrendSeries,
} from "@/services/supabase/team-analysis";
import type { FaultTrendSeries } from "@/services/supabase/team-analysis";
import { useLoadEffect } from "@/hooks/useLoadEffect";

/**
 * Is my coaching working?
 *
 * Each row is one fault measured across the team's recent reviews. A coach can
 * see a per-run report anywhere; what nobody sells is "twelve of fourteen lost
 * the hip in September and three do now".
 */

const CHANGE_COLORS = {
  better: "#10b981",
  worse: "#ef4444",
  flat: "#9f9f9f",
} as const;

const TrendRow = ({ series }: { series: FaultTrendSeries }) => {
  const latest = series.points[series.points.length - 1];
  const first = series.points[0];
  const change = series.netChange;

  const tone =
    change === null || change === 0
      ? "flat"
      : change < 0
        ? "better"
        : "worse";
  const color = CHANGE_COLORS[tone];

  const changeLabel =
    change === null
      ? "First measurement"
      : change === 0
        ? "No change"
        : change < 0
          ? `${Math.abs(change)} fewer rider${Math.abs(change) === 1 ? "" : "s"}`
          : `${change} more rider${change === 1 ? "" : "s"}`;

  return (
    <View className="bg-card rounded-2xl p-4 mb-3">
      <View className="flex-row items-center justify-between mb-1">
        <Typography.SubHeading2 className="text-primaryText flex-1" textProps={{ numberOfLines: 1 }}>
          {series.label}
        </Typography.SubHeading2>
        <View className="px-3 py-1 rounded-full" style={{ backgroundColor: `${color}22` }}>
          <Typography.Caption1
            className="font-poppins-medium"
            textProps={{ style: { color } }}
          >
            {changeLabel}
          </Typography.Caption1>
        </View>
      </View>

      <Typography.Body2 className="text-secondaryText">
        {latest
          ? `${latest.affectedRiders} of ${latest.ridersInBatch || "?"} riders in the latest review`
          : "No data"}
      </Typography.Body2>

      {series.points.length > 1 ? (
        <View className="flex-row items-end gap-x-2 mt-3">
          {series.points.map((p) => {
            const pct =
              p.prevalencePct ??
              (p.ridersInBatch > 0
                ? Math.round((p.affectedRiders / p.ridersInBatch) * 100)
                : 0);
            // Bars are relative to the squad, so two reviews of different
            // sizes stay comparable.
            const height = Math.max(6, Math.round((pct / 100) * 56));
            return (
              <View key={p.batchId} className="flex-1 items-center">
                <View
                  style={{ height, backgroundColor: color, opacity: 0.5 }}
                  className="w-full rounded-t-md"
                />
                <Typography.Caption1
                  className="text-secondaryText mt-1"
                  textProps={{ numberOfLines: 1 }}
                >
                  {pct}%
                </Typography.Caption1>
              </View>
            );
          })}
        </View>
      ) : null}

      {series.points.length > 1 && first ? (
        <Typography.Caption1 className="text-secondaryText mt-2">
          Oldest review on the left ({new Date(first.batchDate).toLocaleDateString()})
        </Typography.Caption1>
      ) : null}
    </View>
  );
};

const TeamTrendScreen = () => {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ teamId?: string | string[] }>();
  const teamId =
    typeof params.teamId === "string"
      ? params.teamId
      : Array.isArray(params.teamId)
        ? params.teamId[0]
        : undefined;

  const [rows, setRows] = useState<FaultTrendSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!teamId) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      setRows(toFaultTrendSeries(await getTeamFaultTrend(teamId, 6)));
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Could not load the trend");
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useLoadEffect(load);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const improving = useMemo(
    () => rows.filter((r) => (r.netChange ?? 0) < 0).length,
    [rows],
  );

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">Progress</Typography.Heading3>
          <View style={{ width: 26 }} />
        </View>

        {loading ? (
          <Loader message="Loading progress..." />
        ) : error ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Ionicons name="trending-up-outline" size={44} color="#9f9f9f" />}
            message="Run two reviews of this team and this screen will show what moved between them."
          />
        ) : (
          <ScrollView
            className="flex-1 px-5"
            contentContainerClassName="pb-10"
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            }
          >
            <Typography.Body2 className="text-secondaryText mb-4">
              {improving > 0
                ? `${improving} of ${rows.length} faults affect fewer riders than they did at the start.`
                : "Faults across your recent reviews, most widespread first."}
            </Typography.Body2>
            {rows.map((s) => (
              <TrendRow key={s.faultCode} series={s} />
            ))}
          </ScrollView>
        )}
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default TeamTrendScreen;
