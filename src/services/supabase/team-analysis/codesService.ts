import { supabase } from "@/lib/supabase";
import type { CreateTeamCodeInput, RedeemCodeResult, TeamCode } from "./types";

/**
 * Team codes: a coach mints one code, reads it out at practice, and every
 * rider who enters it gets premium and lands on the roster in the same step.
 *
 * All of this goes through SECURITY DEFINER RPCs (migration 102) rather than
 * table access — a code is a bearer token, so it must never be selectable by
 * anyone but the coach who owns it.
 */

/** Codes for one team, newest first. Coach only; throws otherwise. */
export async function listTeamCodes(teamId: string): Promise<TeamCode[]> {
  const { data, error } = await supabase.rpc("list_team_codes", {
    p_team_id: teamId,
  });
  if (error) throw error;
  return (data ?? []) as TeamCode[];
}

export async function createTeamCode(
  input: CreateTeamCodeInput,
): Promise<{ codeId: string; code: string; expiresAt: string | null }> {
  const { data, error } = await supabase.rpc("create_team_code", {
    p_team_id: input.teamId,
    p_duration_months: input.durationMonths ?? 12,
    p_max_redemptions: input.maxRedemptions ?? 30,
    p_code_expires_at: input.codeExpiresAt ?? null,
    p_label: input.label ?? null,
  });
  if (error) throw error;

  const row = (Array.isArray(data) ? data[0] : data) as
    | { code_id: string; code: string; expires_at: string | null }
    | undefined;
  if (!row?.code) throw new Error("Could not create a team code");

  return { codeId: row.code_id, code: row.code, expiresAt: row.expires_at };
}

/** Turn a code off without deleting it, so redemption history survives. */
export async function setTeamCodeActive(
  codeId: string,
  active: boolean,
): Promise<void> {
  const { error } = await supabase.rpc("set_team_code_active", {
    p_code_id: codeId,
    p_active: active,
  });
  if (error) throw error;
}

/**
 * Redeem any code — single, team, or master. Same RPC the promo screen uses;
 * the extra fields tell the caller whether a team was joined or coach access
 * was granted, so the UI can route somewhere useful afterwards.
 */
export async function redeemCode(code: string): Promise<RedeemCodeResult> {
  const trimmed = code.trim();
  if (!trimmed) {
    return {
      success: false,
      message: "Enter a code.",
      expiresAt: null,
      isLifetime: false,
      kind: null,
      teamId: null,
      teamName: null,
      schoolId: null,
      grantedCoachRole: false,
    };
  }

  const { data, error } = await supabase.rpc("redeem_promo_code", {
    p_code: trimmed,
  });
  if (error) throw error;

  const row = (Array.isArray(data) ? data[0] : data) as
    | Record<string, unknown>
    | undefined;

  return {
    success: row?.success === true,
    message:
      typeof row?.message === "string" ? row.message : "Could not redeem this code.",
    expiresAt: typeof row?.expires_at === "string" ? row.expires_at : null,
    isLifetime: row?.is_lifetime === true,
    kind: (row?.kind as RedeemCodeResult["kind"]) ?? null,
    teamId: typeof row?.team_id === "string" ? row.team_id : null,
    teamName: typeof row?.team_name === "string" ? row.team_name : null,
    schoolId: typeof row?.school_id === "string" ? row.school_id : null,
    grantedCoachRole: row?.granted_coach_role === true,
  };
}

/** Seats left on a code, or null when it is unlimited. */
export function seatsRemaining(code: TeamCode): number | null {
  if (code.max_redemptions == null) return null;
  return Math.max(code.max_redemptions - code.redemption_count, 0);
}

/** A code is usable only if it is active, in date, and has seats left. */
export function isCodeUsable(code: TeamCode): boolean {
  if (!code.is_active) return false;
  if (code.code_expires_at && new Date(code.code_expires_at).getTime() <= Date.now()) {
    return false;
  }
  const left = seatsRemaining(code);
  return left === null || left > 0;
}
