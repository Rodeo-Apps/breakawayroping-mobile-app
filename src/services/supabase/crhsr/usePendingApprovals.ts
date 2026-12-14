import { useCallback, useMemo, useState } from "react";
import {
  getPendingSchoolAffiliations,
  getSchoolTeams,
  getTeamJoinRequests,
} from "./affiliationService";
import { getMyStaffRoles } from "./coachService";
import type { PendingSchoolAffiliation, TeamJoinRequest } from "./types";
import { useLoadEffect } from '@/hooks/useLoadEffect';

export type PendingApprovals = {
  /** Pending school affiliation requests across all verified schools. */
  schoolAffiliations: PendingSchoolAffiliation[];
  /** Pending team join requests across all teams the coach manages. */
  teamJoinRequests: TeamJoinRequest[];
};

/**
 * Aggregates everything a verified coach needs to act on: pending school
 * affiliations for every school they are verified at, plus pending team join
 * requests for every team belonging to those schools.
 *
 * When `schoolId` is provided the result is scoped to that single school.
 */
export const usePendingApprovals = (schoolId?: string) => {
  const [schoolAffiliations, setSchoolAffiliations] = useState<
    PendingSchoolAffiliation[]
  >([]);
  const [teamJoinRequests, setTeamJoinRequests] = useState<TeamJoinRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const roles = await getMyStaffRoles();
      const verified = roles.filter(
        (r) => r.is_verified && (!schoolId || r.school_id === schoolId),
      );

      // School-level affiliation requests for each verified school.
      const affiliationsBySchool = await Promise.all(
        verified.map(async (role) => {
          const rows = await getPendingSchoolAffiliations(role.school_id);
          return rows.map((row) => ({
            ...row,
            school_name: role.school_name,
          }));
        }),
      );

      // Team-level join requests for every team owned by those schools.
      const teamsBySchool = await Promise.all(
        verified.map((role) => getSchoolTeams(role.school_id)),
      );
      const teams = teamsBySchool.flat();
      const joinRequestsByTeam = await Promise.all(
        teams.map(async (team) => {
          const rows = await getTeamJoinRequests(team.id);
          return rows.map((row) => ({ ...row, team_name: team.name }));
        }),
      );

      setSchoolAffiliations(affiliationsBySchool.flat());
      setTeamJoinRequests(joinRequestsByTeam.flat());
    } catch (e: any) {
      setSchoolAffiliations([]);
      setTeamJoinRequests([]);
      setError(
        typeof e?.message === "string"
          ? e.message
          : "Failed to load pending approvals",
      );
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useLoadEffect(reload);

  const totalPending = useMemo(
    () => schoolAffiliations.length + teamJoinRequests.length,
    [schoolAffiliations, teamJoinRequests],
  );

  return {
    schoolAffiliations,
    teamJoinRequests,
    totalPending,
    loading,
    error,
    reload,
  };
};
