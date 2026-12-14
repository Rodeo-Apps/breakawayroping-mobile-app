import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  Avatar,
  EmptyState,
  Loader,
  ScreenWrapper,
} from "@/components";
import { Typography } from "@/utils/typography";
import { showAlert } from "@/utils/toast";
import {
  decideSchoolAffiliation,
  decideTeamJoin,
  usePendingApprovals,
} from "@/services/supabase/crhsr";
import type {
  PendingSchoolAffiliation,
  TeamJoinRequest,
} from "@/services/supabase/crhsr";

const displayName = (full: string | null, name: string | null) =>
  full?.trim() || name?.trim() || "Athlete";

const ManageAffiliationsScreen = () => {
  const params = useLocalSearchParams<{ schoolId?: string }>();
  const schoolId = typeof params.schoolId === "string" ? params.schoolId : undefined;

  const {
    schoolAffiliations,
    teamJoinRequests,
    totalPending,
    loading,
    error,
    reload,
  } = usePendingApprovals(schoolId);

  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const onRefresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  const handleAffiliation = async (
    item: PendingSchoolAffiliation,
    approve: boolean,
  ) => {
    setBusyId(item.id);
    try {
      await decideSchoolAffiliation(item.id, approve);
      showAlert(approve ? "Athlete approved" : "Request declined", "success");
      await reload();
    } catch (e: any) {
      showAlert(e?.message || "Action failed", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleTeamJoin = async (item: TeamJoinRequest, approve: boolean) => {
    setBusyId(item.id);
    try {
      await decideTeamJoin(item.id, approve);
      showAlert(approve ? "Added to team" : "Request declined", "success");
      await reload();
    } catch (e: any) {
      showAlert(e?.message || "Action failed", "error");
    } finally {
      setBusyId(null);
    }
  };

  const ActionRow = ({
    id,
    title,
    subtitle,
    note,
    avatarUri,
    onApprove,
    onDeny,
  }: {
    id: string;
    title: string;
    subtitle: string;
    note?: string | null;
    avatarUri?: string | null;
    onApprove: () => void;
    onDeny: () => void;
  }) => {
    const busy = busyId === id;
    return (
      <View className="bg-card rounded-3xl p-4 mb-3 gap-y-3">
        <View className="flex-row items-center gap-x-3">
          <Avatar uri={avatarUri || undefined} name={title} className="w-11 h-11" />
          <View className="flex-1">
            <Typography.SubHeading2
              className="text-primaryText"
              textProps={{ numberOfLines: 1 }}
            >
              {title}
            </Typography.SubHeading2>
            <Typography.Body2
              className="text-secondaryText"
              textProps={{ numberOfLines: 1 }}
            >
              {subtitle}
            </Typography.Body2>
          </View>
        </View>
        {note ? (
          <Typography.Body2 className="text-secondaryText italic">
            “{note}”
          </Typography.Body2>
        ) : null}
        <View className="flex-row gap-x-3">
          <Pressable
            disabled={busy}
            onPress={onDeny}
            className="flex-1 bg-background-secondary rounded-full py-3 items-center"
          >
            <Typography.Body2 className="text-primaryText">Decline</Typography.Body2>
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={onApprove}
            className="flex-1 bg-primary rounded-full py-3 items-center"
          >
            <Typography.Body2 className="text-onPrimary">
              {busy ? "..." : "Approve"}
            </Typography.Body2>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <ScreenWrapper>
      {/* Header */}
      <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={26} color="#000" />
        </Pressable>
        <Typography.Heading3 className="text-primaryText">
          Approvals
        </Typography.Heading3>
        <View style={{ width: 26 }} />
      </View>

      {loading ? (
        <Loader message="Loading requests..." />
      ) : error ? (
        <EmptyState
          icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
          message={error}
        />
      ) : totalPending === 0 ? (
        <EmptyState
          icon={<Ionicons name="checkmark-done-outline" size={48} color="#9f9f9f" />}
          message="You're all caught up! No pending requests right now."
        />
      ) : (
        <ScrollView
          className="flex-1 px-5"
          contentContainerClassName="pb-10"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          {schoolAffiliations.length > 0 ? (
            <>
              <Typography.SubHeading1 className="text-primaryText mb-3 mt-2">
                School affiliations
              </Typography.SubHeading1>
              {schoolAffiliations.map((item) => (
                <ActionRow
                  key={item.id}
                  id={item.id}
                  title={displayName(item.athlete?.full_name ?? null, item.athlete?.name ?? null)}
                  subtitle={
                    item.school_name
                      ? `Wants to join ${item.school_name}`
                      : "Wants to join your school"
                  }
                  note={item.note}
                  avatarUri={item.athlete?.avatar_url}
                  onApprove={() => handleAffiliation(item, true)}
                  onDeny={() => handleAffiliation(item, false)}
                />
              ))}
            </>
          ) : null}

          {teamJoinRequests.length > 0 ? (
            <>
              <Typography.SubHeading1 className="text-primaryText mb-3 mt-4">
                Team join requests
              </Typography.SubHeading1>
              {teamJoinRequests.map((item) => (
                <ActionRow
                  key={item.id}
                  id={item.id}
                  title={displayName(item.requester?.full_name ?? null, item.requester?.name ?? null)}
                  subtitle={
                    item.team_name
                      ? `Wants to join ${item.team_name}`
                      : "Wants to join a team"
                  }
                  note={item.message}
                  avatarUri={item.requester?.avatar_url}
                  onApprove={() => handleTeamJoin(item, true)}
                  onDeny={() => handleTeamJoin(item, false)}
                />
              ))}
            </>
          ) : null}
        </ScrollView>
      )}
    </ScreenWrapper>
  );
};

export default ManageAffiliationsScreen;
