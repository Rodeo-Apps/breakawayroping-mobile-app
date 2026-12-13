import { supabase } from "@/lib/supabase";
import type {
  MySchoolAffiliation,
  PendingSchoolAffiliation,
  SchoolRosterMember,
  SchoolTeamSummary,
  TeamJoinRequest,
} from "./types";

const PROFILE_SELECT = "id, full_name, name, avatar_url";

// ---------------------------------------------------------------------------
// School-level affiliations (athlete_school_affiliations)
// ---------------------------------------------------------------------------

/** Athlete claims affiliation with a school (creates a pending request). */
export async function requestSchoolAffiliation(
  schoolId: string,
  note?: string,
): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("athlete_school_affiliations")
    .upsert(
      {
        athlete_id: uid,
        school_id: schoolId,
        status: "pending",
        note: note?.trim() || null,
      },
      { onConflict: "athlete_id,school_id" },
    );
  if (error) throw error;
}

/** Current user's school affiliations with school names. */
export async function getMySchoolAffiliations(): Promise<MySchoolAffiliation[]> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return [];

  const { data, error } = await supabase
    .from("athlete_school_affiliations")
    .select(
      "id, athlete_id, school_id, status, approved_by, approved_at, note, created_at, updated_at, schools(name, type)",
    )
    .eq("athlete_id", uid)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: row.id,
    athlete_id: row.athlete_id,
    school_id: row.school_id,
    status: row.status,
    approved_by: row.approved_by,
    approved_at: row.approved_at,
    note: row.note,
    created_at: row.created_at,
    updated_at: row.updated_at,
    school_name: row.schools?.name ?? null,
    school_type: row.schools?.type ?? null,
  }));
}

/** For coaches: pending affiliation requests for a school. */
export async function getPendingSchoolAffiliations(
  schoolId: string,
): Promise<PendingSchoolAffiliation[]> {
  const { data, error } = await supabase
    .from("athlete_school_affiliations")
    .select(`id, athlete_id, school_id, status, note, created_at, athlete:profiles!athlete_school_affiliations_athlete_id_fkey(${PROFILE_SELECT})`)
    .eq("school_id", schoolId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: row.id,
    athlete_id: row.athlete_id,
    school_id: row.school_id,
    status: row.status,
    note: row.note,
    created_at: row.created_at,
    athlete: row.athlete ?? null,
  }));
}

/** Coach approves/denies a school affiliation request. */
export async function decideSchoolAffiliation(
  affiliationId: string,
  approve: boolean,
): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("athlete_school_affiliations")
    .update({
      status: approve ? "approved" : "rejected",
      approved_by: uid,
      approved_at: new Date().toISOString(),
    })
    .eq("id", affiliationId);
  if (error) throw error;
}

/** Approved roster for a school (public). */
export async function getSchoolRoster(schoolId: string): Promise<SchoolRosterMember[]> {
  const { data, error } = await supabase
    .from("athlete_school_affiliations")
    .select(`id, athlete_id, status, athlete:profiles!athlete_school_affiliations_athlete_id_fkey(${PROFILE_SELECT})`)
    .eq("school_id", schoolId)
    .eq("status", "approved")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data || []).map((row: any) => ({
    affiliation_id: row.id,
    athlete_id: row.athlete_id,
    full_name: row.athlete?.full_name ?? null,
    name: row.athlete?.name ?? null,
    avatar_url: row.athlete?.avatar_url ?? null,
    status: row.status,
  }));
}

/** Teams that belong to a school (public). */
export async function getSchoolTeams(schoolId: string): Promise<SchoolTeamSummary[]> {
  const { data, error } = await supabase
    .from("coaching_teams")
    .select("id, name, description, team_type, team_members(count)")
    .eq("school_id", schoolId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    team_type: row.team_type,
    member_count: Array.isArray(row.team_members)
      ? row.team_members[0]?.count ?? 0
      : 0,
  }));
}

// ---------------------------------------------------------------------------
// Team-level join requests (team_join_requests + RPCs)
// ---------------------------------------------------------------------------

/** Student requests to join a team (RPC notifies coaches). */
export async function requestTeamJoin(teamId: string, message?: string): Promise<string> {
  const { data, error } = await supabase.rpc("request_team_join", {
    p_team_id: teamId,
    p_message: message?.trim() || null,
  });
  if (error) throw error;
  return data as string;
}

/** Pending join requests for a team (coach view). */
export async function getTeamJoinRequests(teamId: string): Promise<TeamJoinRequest[]> {
  const { data, error } = await supabase
    .from("team_join_requests")
    .select(`id, team_id, user_id, message, status, created_at, requester:profiles!team_join_requests_user_id_fkey(${PROFILE_SELECT})`)
    .eq("team_id", teamId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: row.id,
    team_id: row.team_id,
    user_id: row.user_id,
    message: row.message,
    status: row.status,
    created_at: row.created_at,
    requester: row.requester ?? null,
  }));
}

/** Coach approves/denies a team join request (RPC adds member + notifies). */
export async function decideTeamJoin(requestId: string, approve: boolean): Promise<void> {
  const { error } = await supabase.rpc("decide_team_join", {
    p_request_id: requestId,
    p_approve: approve,
  });
  if (error) throw error;
}
