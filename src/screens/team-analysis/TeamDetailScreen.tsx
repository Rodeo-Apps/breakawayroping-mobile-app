import React, { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import {
  Avatar,
  Button,
  EmptyState,
  Input,
  Loader,
  ScreenWrapper,
} from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { showAlert } from "@/utils/toast";
import { supabase } from "@/lib/supabase";
import { PremiumCoachGate } from "./components/PremiumCoachGate";
import {
  getTeamSeatUsage,
  isCodeUsable,
  listBatches,
  seatsRemaining,
  useTeam,
  useTeamCodes,
} from "@/services/supabase/team-analysis";
import type {
  TeamCode,
  TeamMemberWithProfile,
  TeamSeatUsage,
  TeamVideoBatch,
} from "@/services/supabase/team-analysis";
import {
  decideTeamJoin,
  getTeamJoinRequests,
} from "@/services/supabase/crhsr/affiliationService";
import { useSponsoredSeats } from "@/services/supabase/useSponsoredSeats";
import type { TeamJoinRequest } from "@/services/supabase/crhsr/types";

const STATUS_COLORS: Record<string, string> = {
  uploading: "#f59e0b",
  processing: "#52b2cf",
  completed: "#10b981",
  failed: "#ef4444",
};

const BatchRow = ({ batch }: { batch: TeamVideoBatch }) => {
  const color = STATUS_COLORS[batch.status] || "#9f9f9f";
  const date = new Date(batch.upload_date).toLocaleDateString();
  const goTo =
    batch.status === "completed"
      ? `/team-analysis/report?batchId=${batch.id}`
      : `/team-analysis/processing?batchId=${batch.id}`;
  return (
    <Pressable
      onPress={() => router.push(goTo as never)}
      className="bg-card rounded-2xl p-4 mb-3 flex-row items-center gap-x-3"
    >
      <View className="flex-1">
        <Typography.SubHeading2 className="text-primaryText" textProps={{ numberOfLines: 1 }}>
          {batch.batch_name}
        </Typography.SubHeading2>
        <Typography.Body2 className="text-secondaryText">
          {date} · {batch.processed_videos}/{batch.total_videos} analyzed
        </Typography.Body2>
      </View>
      <View className="px-3 py-1 rounded-full" style={{ backgroundColor: `${color}22` }}>
        <Typography.Caption1
          className="font-poppins-medium"
          textProps={{ style: { color } }}
        >
          {batch.status}
        </Typography.Caption1>
      </View>
      <Ionicons name="chevron-forward" size={18} color="#9f9f9f" />
    </Pressable>
  );
};

const MemberRow = ({
  member,
  onRemove,
}: {
  member: TeamMemberWithProfile;
  onRemove: (member: TeamMemberWithProfile) => void;
}) => (
  <View className="flex-row items-center gap-x-3 py-2">
    <Avatar
      uri={member.profile?.avatar_url ?? undefined}
      name={member.profile?.name ?? undefined}
      className="w-10 h-10"
    />
    <View className="flex-1">
      <Typography.Body1 className="text-primaryText" textProps={{ numberOfLines: 1 }}>
        {member.profile?.name || "Rider"}
      </Typography.Body1>
      <Typography.Caption1 className="text-secondaryText">
        {member.role === "assistant_coach"
          ? "Assistant Coach"
          : member.consumes_seat === false
            ? "Rider · own plan"
            : "Rider"}
      </Typography.Caption1>
    </View>
    <Pressable
      onPress={() => onRemove(member)}
      hitSlop={10}
      accessibilityLabel={`Remove ${member.profile?.name || "rider"} from the team`}
    >
      <Ionicons name="person-remove-outline" size={20} color="#ef4444" />
    </Pressable>
  </View>
);

const JoinCodeCard = ({
  teamName,
  joinCode,
  seatsLabel,
  onRotate,
  rotating,
}: {
  teamName: string;
  joinCode: string;
  seatsLabel: string;
  onRotate: () => void;
  rotating: boolean;
}) => {
  const primary = useCSSVariable("--color-primary") as string;
  const share = async () => {
    try {
      await Share.share({
        message: `Join ${teamName} on Breakaway Roping (Rodeo Apps). Open Settings → Join a Team and enter: ${joinCode}`,
      });
    } catch {
      // cancelled
    }
  };

  return (
    <View className="bg-card rounded-3xl p-4 mb-5">
      <View className="flex-row items-center gap-x-3 mb-2">
        <View
          className="w-11 h-11 rounded-2xl items-center justify-center"
          style={{ backgroundColor: `${primary}22` }}
        >
          <Ionicons name="key-outline" size={22} color={primary} />
        </View>
        <View className="flex-1">
          <Typography.SubHeading1 className="text-primaryText">
            Join code
          </Typography.SubHeading1>
          <Typography.Caption1 className="text-secondaryText">
            Athletes use this. Rotate it if it leaks.
          </Typography.Caption1>
        </View>
      </View>
      <Pressable
        onPress={() => share()}
        className="bg-background-secondary rounded-2xl px-4 py-3 flex-row items-center justify-between mt-1"
      >
        <Typography.Heading3 className="text-primaryText tracking-widest">
          {joinCode}
        </Typography.Heading3>
        <Ionicons name="share-outline" size={22} color={primary} />
      </Pressable>
      <Typography.Caption1 className="text-secondaryText mt-2">
        {seatsLabel}
      </Typography.Caption1>
      <View className="flex-row items-center gap-x-4 mt-2">
        <Pressable
          onPress={() =>
            router.push(
              `/team-analysis/join-code?code=${encodeURIComponent(joinCode)}&teamName=${encodeURIComponent(teamName)}` as never,
            )
          }
          className="py-2"
        >
          <Typography.Body2 className="text-primary">Show QR</Typography.Body2>
        </Pressable>
        <Pressable onPress={onRotate} disabled={rotating} className="py-2">
          <Typography.Body2 className="text-secondaryText">
            {rotating ? "Rotating..." : "Rotate code"}
          </Typography.Body2>
        </Pressable>
      </View>
    </View>
  );
};

const TeamCodeCard = ({
  teamName,
  codes,
  loading,
  onCreate,
  onToggle,
}: {
  teamName: string;
  codes: TeamCode[];
  loading: boolean;
  onCreate: () => void;
  onToggle: (code: TeamCode) => void;
}) => {
  const primary = useCSSVariable("--color-primary") as string;
  const active = useMemo(() => codes.find(isCodeUsable), [codes]);

  const share = async (code: TeamCode) => {
    try {
      await Share.share({
        message: `Join ${teamName} on Breakaway Roping (Rodeo Apps). Open the app, go to Settings > Promo code, and enter: ${code.code}`,
      });
    } catch {
      // Sharing cancelled — nothing to report.
    }
  };

  return (
    <View className="bg-card rounded-3xl p-4 mb-5">
      <View className="flex-row items-center gap-x-3 mb-2">
        <View
          className="w-11 h-11 rounded-2xl items-center justify-center"
          style={{ backgroundColor: `${primary}22` }}
        >
          <Ionicons name="key-outline" size={22} color={primary} />
        </View>
        <View className="flex-1">
          <Typography.SubHeading1 className="text-primaryText">
            Team code
          </Typography.SubHeading1>
          <Typography.Caption1 className="text-secondaryText">
            Riders who enter it get premium and join this roster
          </Typography.Caption1>
        </View>
      </View>

      {loading ? (
        <Typography.Body2 className="text-secondaryText py-2">
          Loading codes...
        </Typography.Body2>
      ) : active ? (
        <>
          <Pressable
            onPress={() => share(active)}
            className="bg-background-secondary rounded-2xl px-4 py-3 flex-row items-center justify-between mt-1"
          >
            <Typography.Heading3 className="text-primaryText tracking-widest">
              {active.code}
            </Typography.Heading3>
            <Ionicons name="share-outline" size={22} color={primary} />
          </Pressable>
          <Typography.Caption1 className="text-secondaryText mt-2">
            {(() => {
              const left = seatsRemaining(active);
              const seats =
                left === null
                  ? `${active.redemption_count} used`
                  : `${active.redemption_count} of ${active.max_redemptions} seats used`;
              const expiry = active.code_expires_at
                ? ` · expires ${new Date(active.code_expires_at).toLocaleDateString()}`
                : "";
              return `${seats}${expiry}`;
            })()}
          </Typography.Caption1>
          <Pressable onPress={() => onToggle(active)} className="py-3">
            <Typography.Body2 className="text-secondaryText">
              Turn this code off
            </Typography.Body2>
          </Pressable>
        </>
      ) : (
        <>
          <Typography.Body2 className="text-secondaryText mb-3">
            No active code. Create one and read it out at practice.
          </Typography.Body2>
          <Button title="Create a team code" onPress={onCreate} />
        </>
      )}

      {codes.filter((c) => !isCodeUsable(c)).length > 0 ? (
        <Typography.Caption1 className="text-secondaryText mt-3">
          {codes.filter((c) => !isCodeUsable(c)).length} retired code
          {codes.filter((c) => !isCodeUsable(c)).length === 1 ? "" : "s"} from
          previous seasons
        </Typography.Caption1>
      ) : null}
    </View>
  );
};

type SearchResult = { id: string; name: string | null; username: string | null };

const TeamDetailScreen = () => {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ teamId?: string | string[] }>();
  const teamId =
    typeof params.teamId === "string"
      ? params.teamId
      : Array.isArray(params.teamId)
        ? params.teamId[0]
        : undefined;

  const { team, members, loading, error, reload, addMember, removeMember } =
    useTeam(teamId);
  const { rotateJoinCode, removeMember: removeSponsoredMember } = useSponsoredSeats();
  const {
    codes,
    loading: codesLoading,
    create: createCode,
    setActive: setCodeActive,
  } = useTeamCodes(teamId);

  const [batches, setBatches] = useState<TeamVideoBatch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<TeamJoinRequest[]>([]);

  const [showAdd, setShowAdd] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [seatUsage, setSeatUsage] = useState<TeamSeatUsage | null>(null);
  const [rotating, setRotating] = useState(false);
  const [joinCode, setJoinCode] = useState<string | null>(null);

  const loadSeatUsage = useCallback(async () => {
    if (!teamId) return;
    setSeatUsage(await getTeamSeatUsage(teamId));
  }, [teamId]);

  const loadBatches = useCallback(async () => {
    if (!teamId) return;
    setBatchesLoading(true);
    try {
      setBatches(await listBatches(teamId));
    } catch {
      setBatches([]);
    } finally {
      setBatchesLoading(false);
    }
  }, [teamId]);

  const loadRequests = useCallback(async () => {
    if (!teamId) return;
    try {
      const all = await getTeamJoinRequests(teamId);
      setRequests(all.filter((r) => r.status === "pending"));
    } catch {
      setRequests([]);
    }
  }, [teamId]);

  useFocusEffect(
    useCallback(() => {
      void loadBatches();
      void loadRequests();
      void loadSeatUsage();
    }, [loadBatches, loadRequests, loadSeatUsage]),
  );

  useFocusEffect(
    useCallback(() => {
      setJoinCode(team?.join_code ?? null);
    }, [team?.join_code]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([reload(), loadBatches(), loadRequests(), loadSeatUsage()]);
    setRefreshing(false);
  };

  const memberIds = useMemo(() => new Set(members.map((m) => m.user_id)), [members]);

  const runSearch = async (text: string) => {
    setQuery(text);
    const trimmed = text.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const { data } = await supabase
        .from("profiles")
        .select("id, name, username")
        .or(`name.ilike.%${trimmed}%,username.ilike.%${trimmed}%`)
        .limit(15);
      setResults(((data ?? []) as SearchResult[]).filter((r) => !memberIds.has(r.id)));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleAdd = async (user: SearchResult) => {
    try {
      await addMember({ team_id: teamId as string, user_id: user.id, role: "rider" });
      showAlert(`${user.name || "Rider"} added to the team`, "success");
      setShowAdd(false);
      setQuery("");
      setResults([]);
      void loadSeatUsage();
    } catch (e: any) {
      showAlert(e?.message ?? "Could not add that rider", "error");
    }
  };

  const handleRemove = (member: TeamMemberWithProfile) => {
    Alert.alert(
      `Remove ${member.profile?.name || "this athlete"}?`,
      "Their seat returns immediately and you lose access to their runs. Their account, history, and video stay theirs. If they do not have their own subscription, they lose premium.",
      [
        { text: "Keep on roster", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                if (team?.join_code || team?.is_sponsored) {
                  await removeSponsoredMember(
                    member.id,
                    team?.name,
                    profile?.name,
                  );
                  await reload();
                } else {
                  await removeMember(member.id);
                }
                showAlert(
                  `${member.profile?.name || "Rider"} removed from the roster`,
                  "success",
                );
                void loadSeatUsage();
              } catch (e: any) {
                showAlert(e?.message ?? "Could not remove that rider", "error");
              }
            })();
          },
        },
      ],
    );
  };

  const handleRotate = async () => {
    if (!teamId) return;
    setRotating(true);
    try {
      const next = await rotateJoinCode(teamId);
      setJoinCode(next);
      showAlert("Join code rotated. The old code no longer works.", "success");
      await reload();
    } catch (e: any) {
      showAlert(e?.message ?? "Could not rotate the join code", "error");
    } finally {
      setRotating(false);
    }
  };

  const handleDecideRequest = async (request: TeamJoinRequest, approve: boolean) => {
    try {
      await decideTeamJoin(request.id, approve);
      await Promise.all([reload(), loadRequests()]);
    } catch (e: any) {
      showAlert(e?.message ?? "Could not update that request", "error");
    }
  };

  const handleCreateCode = async () => {
    try {
      const created = await createCode({ durationMonths: 12, maxRedemptions: 30 });
      showAlert(`Team code ${created.code} created`, "success");
    } catch (e: any) {
      showAlert(e?.message ?? "Could not create a team code", "error");
    }
  };

  const handleToggleCode = async (code: TeamCode) => {
    try {
      await setCodeActive(code.id, !code.is_active);
    } catch (e: any) {
      showAlert(e?.message ?? "Could not update that code", "error");
    }
  };

  const riders = members.filter((m) => m.role === "rider");
  const coaches = members.filter((m) => m.role === "assistant_coach");

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText" textProps={{ numberOfLines: 1 }}>
            {team?.name || "Team"}
          </Typography.Heading3>
          <Pressable
            onPress={() => router.push(`/team-analysis/trend?teamId=${teamId}` as never)}
            hitSlop={10}
            accessibilityLabel="Team progress over time"
          >
            <Ionicons name="trending-up-outline" size={24} color="#000" />
          </Pressable>
        </View>

        {loading ? (
          <Loader message="Loading team..." />
        ) : error ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error}
          />
        ) : (
          <ScrollView
            className="flex-1 px-5"
            contentContainerClassName="pb-28"
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            }
          >
            {team?.description ? (
              <Typography.Body2 className="text-secondaryText mb-4">
                {team.description}
              </Typography.Body2>
            ) : null}

            {joinCode ? (
              <JoinCodeCard
                teamName={team?.name || "the team"}
                joinCode={joinCode}
                seatsLabel={
                  seatUsage?.is_sponsored
                    ? seatUsage.seat_limit == null
                      ? `${seatUsage.used} seats in use`
                      : `${seatUsage.used} / ${seatUsage.seat_limit} seats used`
                    : "Share this with athletes"
                }
                onRotate={() => void handleRotate()}
                rotating={rotating}
              />
            ) : (
              <TeamCodeCard
                teamName={team?.name || "the team"}
                codes={codes}
                loading={codesLoading}
                onCreate={handleCreateCode}
                onToggle={handleToggleCode}
              />
            )}

            {/* Pending join requests */}
            {requests.length > 0 ? (
              <View className="bg-card rounded-3xl p-4 mb-5">
                <Typography.SubHeading1 className="text-primaryText mb-2">
                  Requests to join ({requests.length})
                </Typography.SubHeading1>
                {requests.map((r) => (
                  <View key={r.id} className="flex-row items-center gap-x-3 py-2">
                    <Avatar
                      uri={r.requester?.avatar_url ?? undefined}
                      name={r.requester?.name ?? undefined}
                      className="w-10 h-10"
                    />
                    <View className="flex-1">
                      <Typography.Body1
                        className="text-primaryText"
                        textProps={{ numberOfLines: 1 }}
                      >
                        {r.requester?.name || "Rider"}
                      </Typography.Body1>
                      {r.message ? (
                        <Typography.Caption1
                          className="text-secondaryText"
                          textProps={{ numberOfLines: 2 }}
                        >
                          {r.message}
                        </Typography.Caption1>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => handleDecideRequest(r, true)}
                      hitSlop={8}
                      className="mr-3"
                      accessibilityLabel="Approve request"
                    >
                      <Ionicons name="checkmark-circle" size={26} color="#10b981" />
                    </Pressable>
                    <Pressable
                      onPress={() => handleDecideRequest(r, false)}
                      hitSlop={8}
                      accessibilityLabel="Decline request"
                    >
                      <Ionicons name="close-circle" size={26} color="#ef4444" />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Roster */}
            <View className="bg-card rounded-3xl p-4 mb-5">
              <View className="flex-row items-center justify-between mb-1">
                <Typography.SubHeading1 className="text-primaryText">
                  Roster
                </Typography.SubHeading1>
                <Pressable
                  onPress={() => setShowAdd(true)}
                  hitSlop={8}
                  className="flex-row items-center gap-x-1"
                >
                  <Ionicons name="person-add-outline" size={18} color="#52b2cf" />
                  <Typography.Body2 className="text-secondaryText">Add</Typography.Body2>
                </Pressable>
              </View>
              <Typography.Caption1 className="text-secondaryText mb-1">
                {members.length} member{members.length === 1 ? "" : "s"}
              </Typography.Caption1>
              {seatUsage?.is_sponsored ? (
                <View className="flex-row items-center gap-x-1 mb-1">
                  <Ionicons name="ribbon-outline" size={14} color="#10b981" />
                  <Typography.Caption1 className="text-emerald-600">
                    {seatUsage.seat_limit == null
                      ? "Sponsored · free premium · unlimited seats"
                      : `Sponsored · free premium · ${seatUsage.used} of ${seatUsage.seat_limit} seats used${
                          seatUsage.available != null
                            ? ` (${seatUsage.available} left)`
                            : ""
                        }`}
                  </Typography.Caption1>
                </View>
              ) : null}
              {members.length === 0 ? (
                <Typography.Body2 className="text-secondaryText py-2">
                  No riders yet. Share the team code above, or add someone by name.
                </Typography.Body2>
              ) : (
                <>
                  {coaches.map((m) => (
                    <MemberRow key={m.id} member={m} onRemove={handleRemove} />
                  ))}
                  {riders.map((m) => (
                    <MemberRow key={m.id} member={m} onRemove={handleRemove} />
                  ))}
                </>
              )}
            </View>

            {/* Past analyses */}
            <Typography.SubHeading1 className="text-primaryText mb-3">
              Past reviews
            </Typography.SubHeading1>
            {batchesLoading ? (
              <Loader message="Loading reviews..." />
            ) : batches.length === 0 ? (
              <EmptyState
                icon={<Ionicons name="film-outline" size={44} color="#9f9f9f" />}
                message="No video reviews yet. Start a new review to upload runs for AI analysis."
              />
            ) : (
              batches.map((b) => <BatchRow key={b.id} batch={b} />)
            )}
          </ScrollView>
        )}

        {!loading && !error ? (
          <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-3 bg-background gap-y-3">
            <Button
              title="Compare riders or runs"
              variant="outlined"
              onPress={() =>
                router.push(`/team-analysis/compare?teamId=${teamId}` as never)
              }
            />
            <Button
              title="Start new video review"
              onPress={() =>
                router.push(`/team-analysis/new-review?teamId=${teamId}` as never)
              }
            />
          </View>
        ) : null}

        {/* Add rider by name */}
        <Modal visible={showAdd} animationType="slide" transparent>
          <View className="flex-1 justify-end bg-black/40">
            <View className="bg-background rounded-t-3xl p-5 max-h-[80%]">
              <View className="flex-row items-center justify-between mb-3">
                <Typography.SubHeading1 className="text-primaryText">
                  Add a rider
                </Typography.SubHeading1>
                <Pressable onPress={() => setShowAdd(false)} hitSlop={10}>
                  <Ionicons name="close" size={24} color="#9f9f9f" />
                </Pressable>
              </View>
              <Typography.Body2 className="text-secondaryText mb-3">
                Riders added this way do not get premium — only the team code
                does that. They keep whatever plan they already have.
              </Typography.Body2>
              <Input
                placeholder="Search by name or username"
                value={query}
                onChangeText={runSearch}
                inputProps={{ autoCapitalize: "none" }}
              />
              <ScrollView className="mt-3" keyboardShouldPersistTaps="handled">
                {searching ? (
                  <Typography.Body2 className="text-secondaryText py-3">
                    Searching...
                  </Typography.Body2>
                ) : results.length === 0 && query.trim().length >= 2 ? (
                  <Typography.Body2 className="text-secondaryText py-3">
                    Nobody found. They need a Rodeo Apps account first — the
                    team code handles that in one step.
                  </Typography.Body2>
                ) : (
                  results.map((r) => (
                    <Pressable
                      key={r.id}
                      onPress={() => handleAdd(r)}
                      className="flex-row items-center gap-x-3 py-3"
                    >
                      <Avatar name={r.name ?? undefined} className="w-10 h-10" />
                      <View className="flex-1">
                        <Typography.Body1 className="text-primaryText">
                          {r.name || "Rider"}
                        </Typography.Body1>
                        {r.username ? (
                          <Typography.Caption1 className="text-secondaryText">
                            @{r.username}
                          </Typography.Caption1>
                        ) : null}
                      </View>
                      <Ionicons name="add-circle-outline" size={22} color="#52b2cf" />
                    </Pressable>
                  ))
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default TeamDetailScreen;
