import { supabase } from "@/lib/supabase";
import type {
  AddTeamMemberInput,
  CoachingTeam,
  CoachingTeamWithMeta,
  CreateTeamInput,
  TeamMemberRole,
  TeamMemberWithProfile,
} from "./types";

const TEAM_COLUMNS_CORE =
  "id, name, description, team_type, school_id, owner_id, created_at, updated_at";
const TEAM_COLUMNS =
  `${TEAM_COLUMNS_CORE}, is_sponsored, seat_limit, expires_at, sponsorship_status, join_code`;

function isMissingColumn(error: { message?: string; code?: string } | null) {
  const msg = error?.message ?? "";
  return (
    error?.code === "42703" ||
    /is_sponsored|seat_limit|expires_at|sponsorship_status|join_code|consumes_seat|status/i.test(msg)
  );
}

/**
 * List teams the current user can see (RLS already restricts to teams they are
 * a member/coach of). Optionally filter by school or type.
 */
export async function listTeams(options?: {
  schoolId?: string;
  teamType?: "school" | "custom";
}): Promise<CoachingTeamWithMeta[]> {
  let query = supabase
    .from("coaching_teams")
    .select(`${TEAM_COLUMNS}, team_members(status), schools(name)`)
    .order("updated_at", { ascending: false });

  if (options?.schoolId) query = query.eq("school_id", options.schoolId);
  if (options?.teamType) query = query.eq("team_type", options.teamType);

  let { data, error } = await query;
  if (error && isMissingColumn(error)) {
    let fallback = supabase
      .from("coaching_teams")
      .select(`${TEAM_COLUMNS_CORE}, team_members(status), schools(name)`)
      .order("updated_at", { ascending: false });
    if (options?.schoolId) fallback = fallback.eq("school_id", options.schoolId);
    if (options?.teamType) fallback = fallback.eq("team_type", options.teamType);
    const retry = await fallback;
    data = retry.data as typeof data;
    error = retry.error;
  }
  if (error) throw error;

  return (data || []).map((row: any) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    team_type: row.team_type,
    school_id: row.school_id,
    owner_id: row.owner_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    member_count: Array.isArray(row.team_members)
      ? row.team_members.filter(
          (member: { status?: string | null }) =>
            !member?.status || member.status === "active",
        ).length
      : 0,
    school_name: row.schools?.name ?? null,
    is_sponsored: row.is_sponsored ?? false,
    seat_limit: row.seat_limit ?? null,
    expires_at: row.expires_at ?? null,
    sponsorship_status: row.sponsorship_status ?? null,
    join_code: row.join_code ?? null,
  }));
}

export async function getTeamById(
  teamId: string,
): Promise<CoachingTeamWithMeta | null> {
  let { data, error } = await supabase
    .from("coaching_teams")
    .select(`${TEAM_COLUMNS}, schools(name)`)
    .eq("id", teamId)
    .maybeSingle();
  if (error && isMissingColumn(error)) {
    const retry = await supabase
      .from("coaching_teams")
      .select(`${TEAM_COLUMNS_CORE}, schools(name)`)
      .eq("id", teamId)
      .maybeSingle();
    data = retry.data as typeof data;
    error = retry.error;
  }
  if (error) throw error;
  if (!data) return null;
  const row = data as any;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    team_type: row.team_type,
    school_id: row.school_id,
    owner_id: row.owner_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    school_name: row.schools?.name ?? null,
    is_sponsored: row.is_sponsored ?? false,
    seat_limit: row.seat_limit ?? null,
    expires_at: row.expires_at ?? null,
    sponsorship_status: row.sponsorship_status ?? null,
    join_code: row.join_code ?? null,
  };
}

export async function createTeam(
  input: CreateTeamInput,
): Promise<CoachingTeam> {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error("You must be signed in to create a team");

  const { data, error } = await supabase
    .from("coaching_teams")
    .insert({
      name: input.name,
      description: input.description ?? null,
      team_type: input.team_type,
      school_id: input.team_type === "school" ? input.school_id ?? null : null,
      owner_id: userId,
    })
    .select(TEAM_COLUMNS)
    .single();
  if (error) throw error;
  return data as CoachingTeam;
}

export async function updateTeam(
  teamId: string,
  updates: Partial<Pick<CoachingTeam, "name" | "description">>,
): Promise<CoachingTeam> {
  const { data, error } = await supabase
    .from("coaching_teams")
    .update(updates)
    .eq("id", teamId)
    .select(TEAM_COLUMNS)
    .single();
  if (error) throw error;
  return data as CoachingTeam;
}

export async function deleteTeam(teamId: string): Promise<void> {
  const { error } = await supabase
    .from("coaching_teams")
    .delete()
    .eq("id", teamId);
  if (error) throw error;
}

// ---- Roster ----

export async function listTeamMembers(
  teamId: string,
): Promise<TeamMemberWithProfile[]> {
  let { data, error } = await supabase
    .from("team_members")
    .select("id, team_id, user_id, role, joined_at, status, consumes_seat, profiles!team_members_user_id_fkey(id, name, avatar_url)")
    .eq("team_id", teamId)
    .eq("status", "active")
    .order("joined_at", { ascending: true });
  if (error && isMissingColumn(error)) {
    const retry = await supabase
      .from("team_members")
      .select("id, team_id, user_id, role, joined_at, profiles!team_members_user_id_fkey(id, name, avatar_url)")
      .eq("team_id", teamId)
      .order("joined_at", { ascending: true });
    data = retry.data as typeof data;
    error = retry.error;
  }
  if (error) throw error;

  return (data || []).map((row: any) => ({
    id: row.id,
    team_id: row.team_id,
    user_id: row.user_id,
    role: row.role,
    joined_at: row.joined_at,
    status: row.status ?? "active",
    consumes_seat: row.consumes_seat ?? true,
    profile: row.profiles
      ? {
          id: row.profiles.id,
          name: row.profiles.name,
          avatar_url: row.profiles.avatar_url ?? null,
        }
      : null,
  }));
}

export async function addTeamMember(
  input: AddTeamMemberInput,
): Promise<TeamMemberWithProfile> {
  const { data, error } = await supabase
    .from("team_members")
    .insert({
      team_id: input.team_id,
      user_id: input.user_id,
      role: input.role ?? "rider",
    })
    .select("id, team_id, user_id, role, joined_at, profiles!team_members_user_id_fkey(id, name, avatar_url)")
    .single();
  if (error) throw error;
  const row = data as any;
  return {
    id: row.id,
    team_id: row.team_id,
    user_id: row.user_id,
    role: row.role,
    joined_at: row.joined_at,
    profile: row.profiles
      ? {
          id: row.profiles.id,
          name: row.profiles.name,
          avatar_url: row.profiles.avatar_url ?? null,
        }
      : null,
  };
}

export async function updateTeamMemberRole(
  memberId: string,
  role: TeamMemberRole,
): Promise<void> {
  const { error } = await supabase
    .from("team_members")
    .update({ role })
    .eq("id", memberId);
  if (error) throw error;
}

export async function removeTeamMember(memberId: string): Promise<void> {
  const { error } = await supabase
    .from("team_members")
    .delete()
    .eq("id", memberId);
  if (error) throw error;
}

/**
 * Seat usage for a sponsored team.
 *
 * Riders occupy seats; coaches do not. `seat_limit` / `available` are null when
 * the team has no cap (unlimited). Non-sponsored teams return is_sponsored=false.
 */
export interface TeamSeatUsage {
  used: number;
  seat_limit: number | null;
  available: number | null;
  is_sponsored: boolean;
}

export async function getTeamSeatUsage(
  teamId: string,
): Promise<TeamSeatUsage | null> {
  const { data, error } = await supabase.rpc("team_seat_usage", {
    p_team_id: teamId,
  });
  if (error) {
    console.error("Error fetching seat usage:", error);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    used: row.used ?? 0,
    seat_limit: row.seat_limit ?? null,
    available: row.available ?? null,
    is_sponsored: row.is_sponsored ?? false,
  };
}
