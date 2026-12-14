import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { VideoView, useVideoPlayer } from "expo-video";
import { EmptyState, Loader, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { faultLabel } from "@/constants/faultTaxonomy";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import {
  getTeamVideoPlaybackUrl,
  getTeamVideoWithResult,
} from "@/services/supabase/team-analysis";
import type { TeamVideoWithResult } from "@/services/supabase/team-analysis";
import { useLoadEffect } from "@/hooks/useLoadEffect";

function RunPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
  });
  return (
    <VideoView
      player={player}
      style={{ width: "100%", height: 220, backgroundColor: "#111" }}
      allowsPictureInPicture
      fullscreenOptions={{ enable: true }}
    />
  );
}

const RunDetailScreen = () => {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ videoId?: string | string[] }>();
  const videoId =
    typeof params.videoId === "string"
      ? params.videoId
      : Array.isArray(params.videoId)
        ? params.videoId[0]
        : undefined;

  const [video, setVideo] = useState<TeamVideoWithResult | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!videoId) {
      setLoading(false);
      return;
    }
    try {
      const row = await getTeamVideoWithResult(videoId);
      setVideo(row);
      if (row) setPlaybackUrl(await getTeamVideoPlaybackUrl(row));
    } catch (e: any) {
      setError(e?.message || "Could not open this run");
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useLoadEffect(load);

  const score =
    typeof video?.result?.analysis_data?.overall_score === "number"
      ? video.result.analysis_data.overall_score
      : null;
  const mistakes = video?.result?.mistakes_identified ?? [];
  const summary = video?.result?.analysis_data?.summary;

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">
            Run
          </Typography.Heading3>
          <View style={{ width: 26 }} />
        </View>

        {loading ? (
          <Loader message="Loading run..." />
        ) : error || !video ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error || "This run is not available."}
          />
        ) : (
          <ScrollView className="flex-1" contentContainerClassName="pb-12">
            {playbackUrl ? (
              <RunPlayer uri={playbackUrl} />
            ) : (
              <View className="h-40 items-center justify-center bg-card">
                <Typography.Body2 className="text-secondaryText">
                  Video playback is not available.
                </Typography.Body2>
              </View>
            )}

            <View className="px-5 pt-5 gap-y-4">
              <View className="bg-card rounded-3xl p-4 gap-y-1">
                <Typography.SubHeading1 className="text-primaryText">
                  {video.rider_name || "Rider"}
                </Typography.SubHeading1>
                <Typography.Body2 className="text-secondaryText">
                  {[video.horse_name, video.event_type, video.drill_name]
                    .filter(Boolean)
                    .join(" · ") || "No tags"}
                </Typography.Body2>
                {score !== null ? (
                  <Typography.Heading2 className="text-primary mt-2">
                    {score}
                  </Typography.Heading2>
                ) : null}
                {summary ? (
                  <Typography.Body2 className="text-secondaryText mt-1">
                    {summary}
                  </Typography.Body2>
                ) : null}
              </View>

              <Typography.SubHeading1 className="text-primaryText">
                Faults
              </Typography.SubHeading1>
              {mistakes.length === 0 ? (
                <Typography.Body2 className="text-secondaryText">
                  No faults were flagged on this run.
                </Typography.Body2>
              ) : (
                mistakes.map((mistake, index) => (
                  <View key={`${mistake.category}_${index}`} className="bg-card rounded-2xl p-4">
                    <Typography.SubHeading2 className="text-primaryText">
                      {faultLabel(mistake.category)}
                    </Typography.SubHeading2>
                    {mistake.description ? (
                      <Typography.Body2 className="text-secondaryText mt-1">
                        {mistake.description}
                      </Typography.Body2>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        )}
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default RunDetailScreen;
