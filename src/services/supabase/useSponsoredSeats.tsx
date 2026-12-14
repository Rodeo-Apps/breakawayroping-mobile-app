import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import {
  NONE_ENTITLEMENT,
  parseEntitlement,
  type Entitlement,
} from "@/utils/premiumEntitlement";

export type RedeemSponsorResult = {
  success: boolean;
  errorCode: string | null;
  message: string;
  teamId: string | null;
  teamName: string | null;
  joinCode: string | null;
  entitlement: Entitlement | null;
};

export type JoinTeamResult = {
  success: boolean;
  errorCode: string | null;
  message: string;
  teamId: string | null;
  teamName: string | null;
  consumesSeat: boolean;
};

export type SponsoredMembership = {
  membership_id: string;
  team_id: string;
  team_name: string;
  role: string;
  consumes_seat: boolean;
  joined_at: string;
  join_code: string | null;
  expires_at: string | null;
  coach_name: string | null;
};

export async function fetchEntitlement(userId?: string): Promise<Entitlement> {
  const { data, error } = await supabase.rpc("resolve_entitlement", {
    p_user_id: userId ?? null,
  });
  if (error) throw error;
  return parseEntitlement(data);
}

export async function invokeSponsorshipEndedEmail(input: {
  userIds: string[];
  reason: "removed" | "left" | "team_ended";
  teamName?: string | null;
  coachName?: string | null;
}) {
  if (input.userIds.length === 0) return;
  try {
    await supabase.functions.invoke("send-sponsorship-ended-email", {
      body: {
        user_ids: input.userIds,
        reason: input.reason,
        team_name: input.teamName ?? null,
        coach_name: input.coachName ?? null,
      },
    });
  } catch (error) {
    console.error("send-sponsorship-ended-email", error);
  }
}

export function useSponsoredSeats() {
  const { refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  const redeemSponsorCode = useCallback(
    async (code: string): Promise<RedeemSponsorResult> => {
      const trimmed = code.trim();
      if (!trimmed) {
        return {
          success: false,
          errorCode: "empty",
          message: "Enter a sponsor code.",
          teamId: null,
          teamName: null,
          joinCode: null,
          entitlement: null,
        };
      }

      setBusy(true);
      try {
        const { data, error } = await supabase.rpc("redeem_sponsor_code", {
          p_code: trimmed,
        });
        if (error) throw error;
        const row = (data ?? {}) as Record<string, unknown>;
        if (row.success === true) {
          await refreshProfile();
          return {
            success: true,
            errorCode: null,
            message:
              typeof row.message === "string"
                ? row.message
                : "Sponsor code redeemed.",
            teamId: typeof row.team_id === "string" ? row.team_id : null,
            teamName: typeof row.team_name === "string" ? row.team_name : null,
            joinCode: typeof row.join_code === "string" ? row.join_code : null,
            entitlement: parseEntitlement(row.entitlement) ?? NONE_ENTITLEMENT,
          };
        }
        return {
          success: false,
          errorCode: typeof row.error_code === "string" ? row.error_code : "invalid",
          message:
            typeof row.message === "string"
              ? row.message
              : "Could not redeem that sponsor code.",
          teamId: null,
          teamName: null,
          joinCode: null,
          entitlement: null,
        };
      } catch (error) {
        return {
          success: false,
          errorCode: "unknown",
          message:
            error instanceof Error
              ? error.message
              : "Could not redeem that sponsor code. Try again.",
          teamId: null,
          teamName: null,
          joinCode: null,
          entitlement: null,
        };
      } finally {
        setBusy(false);
      }
    },
    [refreshProfile],
  );

  const joinTeam = useCallback(
    async (joinCode: string): Promise<JoinTeamResult> => {
      const trimmed = joinCode.trim();
      if (!trimmed) {
        return {
          success: false,
          errorCode: "empty",
          message: "Enter a join code.",
          teamId: null,
          teamName: null,
          consumesSeat: false,
        };
      }
      setBusy(true);
      try {
        const { data, error } = await supabase.rpc("join_team_by_code", {
          p_join_code: trimmed,
        });
        if (error) throw error;
        const row = (data ?? {}) as Record<string, unknown>;
        if (row.success === true) await refreshProfile();
        return {
          success: row.success === true,
          errorCode: typeof row.error_code === "string" ? row.error_code : null,
          message: typeof row.message === "string" ? row.message : "Could not join that team.",
          teamId: typeof row.team_id === "string" ? row.team_id : null,
          teamName: typeof row.team_name === "string" ? row.team_name : null,
          consumesSeat: row.consumes_seat === true,
        };
      } catch (error) {
        return {
          success: false,
          errorCode: "unknown",
          message:
            error instanceof Error ? error.message : "Could not join that team. Try again.",
          teamId: null,
          teamName: null,
          consumesSeat: false,
        };
      } finally {
        setBusy(false);
      }
    },
    [refreshProfile],
  );

  const leaveTeam = useCallback(
    async (teamId: string, teamName?: string | null) => {
      const { data, error } = await supabase.rpc("leave_sponsored_team", {
        p_team_id: teamId,
      });
      if (error) throw error;
      const row = (data ?? {}) as Record<string, unknown>;
      if (row.success !== true) {
        throw new Error(typeof row.error === "string" ? row.error : "Could not leave the team.");
      }
      await refreshProfile();
      if (row.should_email === true && typeof row.user_id === "string") {
        await invokeSponsorshipEndedEmail({
          userIds: [row.user_id],
          reason: "left",
          teamName,
        });
      }
      return row;
    },
    [refreshProfile],
  );

  const removeMember = useCallback(
    async (memberId: string, teamName?: string | null, coachName?: string | null) => {
      const { data, error } = await supabase.rpc("remove_sponsored_member", {
        p_member_id: memberId,
      });
      if (error) throw error;
      const row = (data ?? {}) as Record<string, unknown>;
      if (row.success !== true) {
        throw new Error(typeof row.error === "string" ? row.error : "Could not remove that rider.");
      }
      if (row.should_email === true && typeof row.user_id === "string") {
        await invokeSponsorshipEndedEmail({
          userIds: [row.user_id],
          reason: "removed",
          teamName,
          coachName,
        });
      }
      return row;
    },
    [],
  );

  const rotateJoinCode = useCallback(async (teamId: string) => {
    const { data, error } = await supabase.rpc("rotate_team_join_code", {
      p_team_id: teamId,
    });
    if (error) throw error;
    const row = (data ?? {}) as Record<string, unknown>;
    if (row.success !== true) {
      throw new Error(typeof row.error === "string" ? row.error : "Could not rotate the join code.");
    }
    return typeof row.join_code === "string" ? row.join_code : "";
  }, []);

  const listMemberships = useCallback(async (): Promise<SponsoredMembership[]> => {
    const { data, error } = await supabase.rpc("list_my_sponsored_memberships");
    if (error) throw error;
    return (Array.isArray(data) ? data : []) as SponsoredMembership[];
  }, []);

  return {
    busy,
    redeemSponsorCode,
    joinTeam,
    leaveTeam,
    removeMember,
    rotateJoinCode,
    listMemberships,
  };
}
