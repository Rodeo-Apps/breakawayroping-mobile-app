import { useCallback, useEffect, useState } from "react";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeamById,
  listTeamMembers,
  listTeams,
  removeTeamMember,
  updateTeam,
} from "./teamsService";
import type {
  AddTeamMemberInput,
  CoachingTeamWithMeta,
  CreateTeamInput,
  TeamMemberWithProfile,
} from "./types";

/** Loads and manages the list of coaching teams the user can access. */
export const useTeams = (options?: {
  schoolId?: string;
  teamType?: "school" | "custom";
}) => {
  const [teams, setTeams] = useState<CoachingTeamWithMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listTeams(options);
      setTeams(data);
    } catch (e: any) {
      setTeams([]);
      setError(typeof e?.message === "string" ? e.message : "Failed to load teams");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options?.schoolId, options?.teamType]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = useCallback(
    async (input: CreateTeamInput) => {
      const team = await createTeam(input);
      await reload();
      return team;
    },
    [reload],
  );

  const remove = useCallback(
    async (teamId: string) => {
      await deleteTeam(teamId);
      await reload();
    },
    [reload],
  );

  return { teams, loading, error, reload, create, remove };
};

/** Loads a single team plus its roster, with roster mutations. */
export const useTeam = (teamId?: string) => {
  const [team, setTeam] = useState<CoachingTeamWithMeta | null>(null);
  const [members, setMembers] = useState<TeamMemberWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!teamId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [t, m] = await Promise.all([
        getTeamById(teamId),
        listTeamMembers(teamId),
      ]);
      setTeam(t);
      setMembers(m);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load team");
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const addMember = useCallback(
    async (input: AddTeamMemberInput) => {
      const member = await addTeamMember(input);
      await reload();
      return member;
    },
    [reload],
  );

  const removeMember = useCallback(
    async (memberId: string) => {
      await removeTeamMember(memberId);
      await reload();
    },
    [reload],
  );

  const rename = useCallback(
    async (updates: { name?: string; description?: string }) => {
      if (!teamId) return;
      await updateTeam(teamId, updates);
      await reload();
    },
    [teamId, reload],
  );

  return {
    team,
    members,
    loading,
    error,
    reload,
    addMember,
    removeMember,
    rename,
  };
};
