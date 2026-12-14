import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useCSSVariable } from "uniwind";
import {
  Button,
  Dropdown,
  EmptyState,
  Input,
  Loader,
  ScreenWrapper,
} from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { showAlert } from "@/utils/toast";
import { validateVideoFile } from "@/utils/videoUpload";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import {
  createBatchWithVideos,
  rememberTeamVideoSource,
  useTeam,
} from "@/services/supabase/team-analysis";
import type { VideoTagInput } from "@/services/supabase/team-analysis";

const MAX_REVIEW_VIDEOS = 20;
const MAX_VIDEO_MS = 2 * 60 * 1000;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;

const EVENT_OPTIONS = [
  { label: "Practice", value: "Practice" },
  { label: "Jackpot", value: "Jackpot" },
  { label: "Rodeo", value: "Rodeo" },
  { label: "Exhibition", value: "Exhibition" },
  { label: "Other", value: "Other" },
];

type DraftVideo = VideoTagInput & {
  /** stable key for list rendering */
  key: string;
  fileName?: string | null;
};

const NewVideoReviewScreen = () => {
  const { profile } = useAuth();
  const primary = useCSSVariable("--color-primary") as string;
  const params = useLocalSearchParams<{ teamId?: string | string[] }>();
  const teamId =
    typeof params.teamId === "string"
      ? params.teamId
      : Array.isArray(params.teamId)
        ? params.teamId[0]
        : undefined;

  const { team, members, loading } = useTeam(teamId);

  const [batchName, setBatchName] = useState("");
  const [videos, setVideos] = useState<DraftVideo[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [progressText, setProgressText] = useState("");

  const riderOptions = useMemo(
    () =>
      members
        .filter((m) => m.role === "rider")
        .map((m) => ({ label: m.profile?.name || "Rider", value: m.user_id })),
    [members],
  );

  const pickVideos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      allowsMultipleSelection: true,
      selectionLimit: 20,
      videoMaxDuration: 120,
    });
    if (result.canceled || result.assets.length === 0) return;

    const next: DraftVideo[] = [];
    for (const asset of result.assets) {
      const check = validateVideoFile(asset.uri);
      if (!check.valid) {
        showAlert(check.error || "Unsupported video skipped", "warning");
        continue;
      }
      const durationMs =
        typeof asset.duration === "number" && asset.duration > 0
          ? Math.round(asset.duration)
          : null;
      if (durationMs !== null && durationMs > MAX_VIDEO_MS) {
        showAlert("Each video must be under 2 minutes. Trim it and try again.", "warning");
        continue;
      }
      if (typeof asset.fileSize === "number" && asset.fileSize > MAX_VIDEO_BYTES) {
        showAlert("Each video must be under 250 MB. Trim it and try again.", "warning");
        continue;
      }
      next.push({
        key: `${asset.uri}_${Math.random().toString(36).slice(2)}`,
        uri: asset.uri,
        fileName: asset.fileName ?? null,
        rider_id: null,
        horse_name: null,
        event_type: null,
        drill_name: null,
        duration: durationMs,
      });
    }
    setVideos((prev) => {
      const room = MAX_REVIEW_VIDEOS - prev.length;
      if (room <= 0) {
        showAlert("A review can include at most 20 videos", "warning");
        return prev;
      }
      if (next.length > room) {
        showAlert("A review can include at most 20 videos. Extra clips were left out.", "warning");
      }
      return [...prev, ...next.slice(0, room)];
    });
  };

  const updateDraft = (key: string, patch: Partial<DraftVideo>) => {
    setVideos((prev) => prev.map((v) => (v.key === key ? { ...v, ...patch } : v)));
  };

  const removeDraft = (key: string) => {
    setVideos((prev) => prev.filter((v) => v.key !== key));
  };

  const onSubmit = async () => {
    if (!teamId) return;
    if (!batchName.trim()) {
      showAlert("Give this review a name", "warning");
      return;
    }
    if (videos.length === 0) {
      showAlert("Add at least one video", "warning");
      return;
    }
    if (videos.length > MAX_REVIEW_VIDEOS) {
      showAlert("A review can include at most 20 videos", "warning");
      return;
    }
    if (videos.some((v) => !v.rider_id)) {
      showAlert("Tag every video with a rider. The team report counts mistakes by rider.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      setProgressText("Uploading videos...");
      const { batch, videos: inserted } = await createBatchWithVideos({
        teamId,
        batchName: batchName.trim(),
        videos: videos.map((v) => ({
          uri: v.uri,
          rider_id: v.rider_id ?? null,
          horse_name: v.horse_name ?? null,
          event_type: v.event_type ?? null,
          drill_name: v.drill_name ?? null,
          duration: v.duration ?? null,
        })),
        onProgress: (p) =>
          setProgressText(
            `${p.phase === "uploading" ? "Uploading" : "Saving"} video ${p.index + 1} of ${p.total}...`,
          ),
      });

      inserted.forEach((row, i) => {
        const draft = videos[i];
        if (draft?.uri) {
          rememberTeamVideoSource(row.id, draft.uri, draft.duration ?? null);
        }
      });

      router.replace(`/team-analysis/processing?batchId=${batch.id}` as never);
    } catch (e: any) {
      showAlert(e?.message || "Failed to start review", "error");
    } finally {
      setSubmitting(false);
      setProgressText("");
    }
  };

  if (submitting) {
    return (
      <ScreenWrapper>
        <Loader message={progressText || "Working..."} />
      </ScreenWrapper>
    );
  }

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">
            New review
          </Typography.Heading3>
          <View style={{ width: 26 }} />
        </View>

        {loading ? (
          <Loader message="Loading team..." />
        ) : (
          <ScrollView className="flex-1 px-5" contentContainerClassName="pb-28 gap-y-4">
            <Typography.Body2 className="text-secondaryText">
              {team?.name ? `Team: ${team.name}` : ""}
            </Typography.Body2>

            <Input
              label="Review name"
              placeholder="e.g. Week 3 practice runs"
              value={batchName}
              onChangeText={setBatchName}
            />

            <Pressable
              onPress={pickVideos}
              className="border-2 border-dashed border-border rounded-3xl p-6 items-center justify-center gap-y-2"
            >
              <Ionicons name="cloud-upload-outline" size={36} color={primary} />
              <Typography.SubHeading2 className="text-primaryText">
                Add videos
              </Typography.SubHeading2>
              <Typography.Body2 className="text-secondaryText text-center">
                {`Select runs from your library (${videos.length} of 20). MP4/MOV, under 2 minutes each. Tag every video with a rider.`}
              </Typography.Body2>
            </Pressable>

            {videos.length === 0 ? (
              <EmptyState
                icon={<Ionicons name="videocam-outline" size={40} color="#9f9f9f" />}
                message="No videos added yet."
              />
            ) : (
              videos.map((v, idx) => (
                <View key={v.key} className="bg-card rounded-3xl p-4 gap-y-3">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-x-2 flex-1">
                      <Ionicons name="film" size={20} color={primary} />
                      <Typography.SubHeading2
                        className="text-primaryText flex-1"
                        textProps={{ numberOfLines: 1 }}
                      >
                        {v.fileName || `Video ${idx + 1}`}
                      </Typography.SubHeading2>
                    </View>
                    <Pressable onPress={() => removeDraft(v.key)} hitSlop={10}>
                      <Ionicons name="trash-outline" size={20} color="#ef4444" />
                    </Pressable>
                  </View>

                  <Dropdown
                    label="Rider"
                    placeholder={
                      riderOptions.length ? "Assign a rider" : "No riders on roster"
                    }
                    value={v.rider_id ?? undefined}
                    options={riderOptions}
                    onChangeValue={(val) =>
                      updateDraft(v.key, {
                        rider_id: typeof val === "string" ? val : null,
                      })
                    }
                  />
                  <Input
                    label="Horse"
                    placeholder="Horse name"
                    value={v.horse_name ?? ""}
                    onChangeText={(t) => updateDraft(v.key, { horse_name: t })}
                  />
                  <Dropdown
                    label="Event"
                    placeholder="Event type"
                    value={v.event_type ?? undefined}
                    options={EVENT_OPTIONS}
                    onChangeValue={(val) =>
                      updateDraft(v.key, {
                        event_type: typeof val === "string" ? val : null,
                      })
                    }
                  />
                  <Input
                    label="Drill"
                    placeholder="Drill name (optional)"
                    value={v.drill_name ?? ""}
                    onChangeText={(t) => updateDraft(v.key, { drill_name: t })}
                  />
                </View>
              ))
            )}
          </ScrollView>
        )}

        {!loading ? (
          <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-3 bg-background">
            <Button
              title={`Upload & analyze${videos.length ? ` (${videos.length})` : ""}`}
              onPress={onSubmit}
            />
          </View>
        ) : null}
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default NewVideoReviewScreen;
