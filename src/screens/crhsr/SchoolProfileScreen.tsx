import React, { useCallback, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  Avatar,
  Button,
  EmptyState,
  Loader,
  ScreenWrapper,
  TextArea,
} from "@/components";
import { Typography } from "@/utils/typography";
import { showAlert } from "@/utils/toast";
import { useAuth } from "@/provider/AuthProvider";
import {
  getSchoolById,
  getSchoolRoster,
  getSchoolTeams,
  requestSchoolAffiliation,
  requestTeamJoin,
  useCoachStatus,
  usePendingApprovals,
} from "@/services/supabase/crhsr";
import type {
  SchoolRecord,
  SchoolRosterMember,
  SchoolTeamSummary,
} from "@/services/supabase/crhsr";
import { useLoadEffect } from "@/hooks/useLoadEffect";

const DEFAULT_PRIMARY = "#640817"; // maroon fallback

const displayName = (full: string | null, name: string | null) =>
  full?.trim() || name?.trim() || "Athlete";

const SchoolProfileScreen = () => {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ schoolId?: string }>();
  const schoolId = typeof params.schoolId === "string" ? params.schoolId : "";

  const [school, setSchool] = useState<SchoolRecord | null>(null);
  const [roster, setRoster] = useState<SchoolRosterMember[]>([]);
  const [teams, setTeams] = useState<SchoolTeamSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [showJoin, setShowJoin] = useState(false);
  const [joinNote, setJoinNote] = useState("");
  const [joining, setJoining] = useState(false);

  const { isVerifiedForSchool, reload: reloadCoach } = useCoachStatus(schoolId);
  const { totalPending, reload: reloadApprovals } = usePendingApprovals(schoolId);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError(null);
    try {
      const [s, r, t] = await Promise.all([
        getSchoolById(schoolId),
        getSchoolRoster(schoolId),
        getSchoolTeams(schoolId),
      ]);
      setSchool(s);
      setRoster(r);
      setTeams(t);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load school");
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useLoadEffect(load);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), reloadCoach(), reloadApprovals()]);
    setRefreshing(false);
  };

  const onRequestAffiliation = async () => {
    if (!user?.id) {
      showAlert("Please sign in to join a school", "warning");
      return;
    }
    setJoining(true);
    try {
      await requestSchoolAffiliation(schoolId, joinNote.trim() || undefined);
      setShowJoin(false);
      setJoinNote("");
      showAlert("Request sent! A coach will review it.", "success");
    } catch (e: any) {
      showAlert(e?.message || "Failed to send request", "error");
    } finally {
      setJoining(false);
    }
  };

  const onJoinTeam = async (teamId: string, teamName: string) => {
    if (!user?.id) {
      showAlert("Please sign in to join a team", "warning");
      return;
    }
    try {
      await requestTeamJoin(teamId, `Requesting to join ${teamName}`);
      showAlert("Join request sent to the coach.", "success");
    } catch (e: any) {
      showAlert(e?.message || "Failed to send join request", "error");
    }
  };

  if (loading) {
    return (
      <ScreenWrapper>
        <Loader message="Loading school..." />
      </ScreenWrapper>
    );
  }

  if (error || !school) {
    return (
      <ScreenWrapper>
        <View className="flex-row items-center px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
        </View>
        <EmptyState
          icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
          message={error || "School not found"}
        />
      </ScreenWrapper>
    );
  }

  const meta = school.metadata || {};
  const primaryHex =
    (typeof meta.primary_hex === "string" && meta.primary_hex) || DEFAULT_PRIMARY;
  const headCoach = typeof meta.head_coach === "string" ? meta.head_coach : null;
  const website = typeof meta.website === "string" ? meta.website : null;
  const locationParts = [school.city, school.state].filter(Boolean);

  return (
    <ScreenWrapper>
      <ScrollView
        className="flex-1"
        contentContainerClassName="pb-10"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Banner */}
        <View style={{ backgroundColor: primaryHex }} className="px-5 pt-3 pb-6">
          <View className="flex-row items-center justify-between">
            <Pressable onPress={() => router.back()} hitSlop={10}>
              <Ionicons name="chevron-back" size={26} color="#fff" />
            </Pressable>
            {isVerifiedForSchool ? (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/crhsr/manage",
                    params: { schoolId },
                  })
                }
                hitSlop={10}
                className="flex-row items-center gap-x-1"
              >
                <Ionicons name="settings-outline" size={20} color="#fff" />
                {totalPending > 0 ? (
                  <View className="bg-white rounded-full px-2 py-0.5">
                    <Typography.Caption1 textProps={{ style: { color: primaryHex } }}>
                      {totalPending}
                    </Typography.Caption1>
                  </View>
                ) : null}
              </Pressable>
            ) : (
              <View style={{ width: 26 }} />
            )}
          </View>

          <View className="items-center pt-3 gap-y-1">
            <View className="w-20 h-20 rounded-3xl bg-white/20 items-center justify-center mb-2">
              <Ionicons
                name={school.type === "college" ? "school" : "ribbon"}
                size={40}
                color="#fff"
              />
            </View>
            <Typography.Heading2
              className="text-white text-center"
              textProps={{ numberOfLines: 2 }}
            >
              {school.name}
            </Typography.Heading2>
            <Typography.Body2 className="text-white/80 text-center">
              {school.type === "college" ? "College" : "High school"}
              {locationParts.length ? ` · ${locationParts.join(", ")}` : ""}
            </Typography.Body2>
            {school.mascot ? (
              <Typography.Body2 className="text-white/80">
                {school.mascot}
                {school.colors ? ` · ${school.colors}` : ""}
              </Typography.Body2>
            ) : null}
          </View>
        </View>

        {/* Info chips */}
        <View className="px-5 pt-4 gap-y-2">
          {school.association ? (
            <View className="flex-row items-center gap-x-2">
              <Ionicons name="trophy-outline" size={18} color="#9f9f9f" />
              <Typography.Body2 className="text-secondaryText">
                {school.association}
              </Typography.Body2>
            </View>
          ) : null}
          {headCoach ? (
            <View className="flex-row items-center gap-x-2">
              <Ionicons name="person-outline" size={18} color="#9f9f9f" />
              <Typography.Body2 className="text-secondaryText">
                Head coach: {headCoach}
              </Typography.Body2>
            </View>
          ) : null}
          {website ? (
            <View className="flex-row items-center gap-x-2">
              <Ionicons name="globe-outline" size={18} color="#9f9f9f" />
              <Typography.Body2 className="text-secondaryText" textProps={{ numberOfLines: 1 }}>
                {website}
              </Typography.Body2>
            </View>
          ) : null}
        </View>

        {/* Student action */}
        {!isVerifiedForSchool ? (
          <View className="px-5 pt-4">
            <Button
              title="Request to join this school"
              onPress={() => setShowJoin(true)}
            />
          </View>
        ) : null}

        {/* Teams */}
        <View className="px-5 pt-6">
          <Typography.SubHeading1 className="text-primaryText mb-3">
            Teams
          </Typography.SubHeading1>
          {teams.length === 0 ? (
            <Typography.Body2 className="text-secondaryText">
              No teams yet.
            </Typography.Body2>
          ) : (
            teams.map((team) => (
              <View
                key={team.id}
                className="bg-card rounded-3xl p-4 mb-3 flex-row items-center gap-x-3"
              >
                <View className="w-10 h-10 rounded-2xl bg-background-secondary items-center justify-center">
                  <Ionicons name="people" size={20} color="#9f9f9f" />
                </View>
                <View className="flex-1">
                  <Typography.SubHeading2
                    className="text-primaryText"
                    textProps={{ numberOfLines: 1 }}
                  >
                    {team.name}
                  </Typography.SubHeading2>
                  <Typography.Body2 className="text-secondaryText">
                    {team.member_count} member
                    {team.member_count === 1 ? "" : "s"}
                  </Typography.Body2>
                </View>
                {!isVerifiedForSchool ? (
                  <Pressable
                    onPress={() => onJoinTeam(team.id, team.name)}
                    hitSlop={8}
                    className="bg-primary rounded-full px-4 py-2"
                  >
                    <Typography.Body2 className="text-onPrimary">Join</Typography.Body2>
                  </Pressable>
                ) : null}
              </View>
            ))
          )}
        </View>

        {/* Roster */}
        <View className="px-5 pt-6">
          <Typography.SubHeading1 className="text-primaryText mb-3">
            Roster ({roster.length})
          </Typography.SubHeading1>
          {roster.length === 0 ? (
            <Typography.Body2 className="text-secondaryText">
              No athletes on the roster yet.
            </Typography.Body2>
          ) : (
            roster.map((member) => (
              <View
                key={member.affiliation_id}
                className="bg-card rounded-3xl p-3 mb-3 flex-row items-center gap-x-3"
              >
                <Avatar
                  uri={member.avatar_url || undefined}
                  name={displayName(member.full_name, member.name)}
                  className="w-10 h-10"
                />
                <Typography.SubHeading2
                  className="text-primaryText flex-1"
                  textProps={{ numberOfLines: 1 }}
                >
                  {displayName(member.full_name, member.name)}
                </Typography.SubHeading2>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Join request modal */}
      <Modal
        visible={showJoin}
        transparent
        animationType="slide"
        onRequestClose={() => setShowJoin(false)}
      >
        <View className="flex-1 justify-end bg-black/40">
          <View className="bg-background rounded-t-3xl p-5 gap-y-4">
            <View className="flex-row items-center justify-between">
              <Typography.Heading3 className="text-primaryText">
                Join {school.name}
              </Typography.Heading3>
              <Pressable onPress={() => setShowJoin(false)} hitSlop={10}>
                <Ionicons name="close" size={24} color="#000" />
              </Pressable>
            </View>
            <Typography.Body2 className="text-secondaryText">
              Your request will be reviewed by a verified coach. Add a note to
              help them recognize you.
            </Typography.Body2>
            <TextArea
              label="Note (optional)"
              placeholder="e.g. Freshman breakaway roper, class of 2029"
              value={joinNote}
              onChangeText={setJoinNote}
            />
            <Button
              title="Send request"
              onPress={onRequestAffiliation}
              loading={joining}
            />
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
};

export default SchoolProfileScreen;
