import { useCallback, useState } from "react";
import {
  createTeamCode,
  listTeamCodes,
  setTeamCodeActive,
} from "./codesService";
import type { CreateTeamCodeInput, TeamCode } from "./types";
import { useLoadEffect } from "@/hooks/useLoadEffect";

/** A team's codes, with create and deactivate. Coach-only; RLS enforces it. */
export const useTeamCodes = (teamId?: string) => {
  const [codes, setCodes] = useState<TeamCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!teamId) {
      setCodes([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setCodes(await listTeamCodes(teamId));
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load team codes");
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useLoadEffect(reload);

  const create = useCallback(
    async (input: Omit<CreateTeamCodeInput, "teamId">) => {
      if (!teamId) throw new Error("No team selected");
      const created = await createTeamCode({ ...input, teamId });
      await reload();
      return created;
    },
    [teamId, reload],
  );

  const setActive = useCallback(
    async (codeId: string, active: boolean) => {
      await setTeamCodeActive(codeId, active);
      await reload();
    },
    [reload],
  );

  return { codes, loading, error, reload, create, setActive };
};
