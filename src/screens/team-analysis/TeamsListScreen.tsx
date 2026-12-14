import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import {
  Button,
  EmptyState,
  Input,
  Loader,
  ScreenWrapper,
  TextArea,
} from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { showAlert } from "@/utils/toast";
import { useTeams } from "@/services/supabase/team-analysis";
import type { CoachingTeamWithMeta, TeamType } from "@/services/supabase/team-analysis";
import { PremiumCoachGate } from "./components/PremiumCoachGate";

type FilterKey = "all" | "school" | "custom";

const TeamCard = ({ team }: { team: CoachingTeamWithMeta }) => {
  const primary = useCSSVariable("--color-primary") as string;
  const accent = useCSSVariable("--color-accent") as string;
  const isSchool = team.team_type === "school";
  return (
    <Pressable
      onPress={() => router.push(`/team-analysis/${team.id}`)}
      className="bg-card rounded-3xl p-4 mb-3 flex-row items-center gap-x-3"
    >
      <View
        className="w-12 h-12 rounded-2xl items-center justify-center"
        style={{ backgroundColor: isSchool ? `${primary}22` : `${accent}22` }}
      >
        <Ionicons
          name={isSchool ? "school" : "people"}
          size={24}
          color={isSchool ? primary : accent}
        />
      </View>
      <View className="flex-1">
        <Typography.SubHeading2 className="text-primaryText" textProps={{ numberOfLines: 1 }}>
          {team.name}
        </Typography.SubHeading2>
        <Typography.Body2 className="text-secondaryText" textProps={{ numberOfLines: 1 }}>
          {isSchool
            ? team.school_name || "School team"
            : "Custom coaching team"}
          {typeof team.member_count === "number"
            ? ` · ${team.member_count} member${team.member_count === 1 ? "" : "s"}`
            : ""}
        </Typography.Body2>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#9f9f9f" />
    </Pressable>
  );
};

const TeamsListScreen = () => {
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ schoolId?: string; filter?: string }>();
  const schoolId = typeof params.schoolId === "string" ? params.schoolId : undefined;
  const primary = useCSSVariable("--color-primary") as string;

  const [filter, setFilter] = useState<FilterKey>(
    params.filter === "school" || params.filter === "custom"
      ? (params.filter as FilterKey)
      : "all",
  );

  const { teams, loading, error, reload, create } = useTeams(
    schoolId ? { schoolId } : undefined,
  );

  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const filtered = useMemo(() => {
    if (filter === "all") return teams;
    return teams.filter((t) => t.team_type === filter);
  }, [teams, filter]);

  const onRefresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  const onCreate = async () => {
    if (!name.trim()) {
      showAlert("Please enter a team name", "warning");
      return;
    }
    setCreating(true);
    try {
      // School-team creation requires picking a school; this quick-create makes
      // a custom coaching team. School teams are created from the school page.
      const team = await create({
        name: name.trim(),
        description: description.trim() || null,
        team_type: schoolId ? ("school" as TeamType) : ("custom" as TeamType),
        school_id: schoolId ?? null,
      });
      setShowCreate(false);
      setName("");
      setDescription("");
      showAlert("Team created", "success");
      router.push(`/team-analysis/${team.id}`);
    } catch (e: any) {
      showAlert(e?.message || "Failed to create team", "error");
    } finally {
      setCreating(false);
    }
  };

  const renderFilterTab = (k: FilterKey, label: string) => {
    const active = filter === k;
    return (
      <Pressable
        key={k}
        onPress={() => setFilter(k)}
        className={`px-4 py-2 rounded-full ${active ? "bg-primary" : "bg-card"}`}
      >
        <Typography.Body2 className={active ? "text-onPrimary" : "text-secondaryText"}>
          {label}
        </Typography.Body2>
      </Pressable>
    );
  };

  return (
    <PremiumCoachGate profile={profile}>
      <ScreenWrapper>
        {/* Header */}
        <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
          <Pressable onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color="#000" />
          </Pressable>
          <Typography.Heading3 className="text-primaryText">Teams</Typography.Heading3>
          <Pressable onPress={() => setShowCreate(true)} hitSlop={10}>
            <Ionicons name="add-circle" size={28} color={primary} />
          </Pressable>
        </View>

        {/* Filters */}
        <View className="flex-row gap-x-2 px-5 pb-3">
          {renderFilterTab("all", "All")}
          {renderFilterTab("school", "School")}
          {renderFilterTab("custom", "Custom")}
        </View>

        {loading ? (
          <Loader message="Loading teams..." />
        ) : error ? (
          <EmptyState
            icon={<Ionicons name="warning-outline" size={40} color="#ef4444" />}
            message={error}
          />
        ) : filtered.length === 0 ? (
          <View className="flex-1">
            <EmptyState
              icon={<Ionicons name="people-outline" size={48} color="#9f9f9f" />}
              message="No teams yet. Create a coaching team to start uploading and analyzing team videos."
            />
            <View className="px-5">
              <Button title="Create a team" onPress={() => setShowCreate(true)} />
            </View>
          </View>
        ) : (
          <ScrollView
            className="flex-1 px-5"
            contentContainerClassName="pb-10"
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
            }
          >
            {filtered.map((t) => (
              <TeamCard key={t.id} team={t} />
            ))}
          </ScrollView>
        )}

        {/* Create modal */}
        <Modal
          visible={showCreate}
          transparent
          animationType="slide"
          onRequestClose={() => setShowCreate(false)}
        >
          <View className="flex-1 justify-end bg-black/40">
            <View className="bg-background rounded-t-3xl p-5 gap-y-4">
              <View className="flex-row items-center justify-between">
                <Typography.Heading3 className="text-primaryText">
                  New team
                </Typography.Heading3>
                <Pressable onPress={() => setShowCreate(false)} hitSlop={10}>
                  <Ionicons name="close" size={24} color="#000" />
                </Pressable>
              </View>
              <Input
                label="Team name"
                placeholder="e.g. Varsity Breakaway Squad"
                value={name}
                onChangeText={setName}
              />
              <TextArea
                label="Description (optional)"
                placeholder="What is this team about?"
                value={description}
                onChangeText={setDescription}
              />
              <Button
                title="Create team"
                onPress={onCreate}
                loading={creating}
              />
            </View>
          </View>
        </Modal>
      </ScreenWrapper>
    </PremiumCoachGate>
  );
};

export default TeamsListScreen;
