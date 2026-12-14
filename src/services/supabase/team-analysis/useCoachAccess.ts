import { useCallback, useState } from "react";
import { fetchCoachAccess } from "./coachAccessService";
import type { CoachAccess } from "./types";
import { useLoadEffect } from "@/hooks/useLoadEffect";

const DENIED: CoachAccess = {
  isPremium: false,
  isVerifiedCoach: false,
  canUseCoachTools: false,
  pendingCredential: false,
};

/**
 * Coach entitlement for the signed-in user. Fails closed: any error leaves the
 * gate shut rather than showing tools the database will then refuse.
 */
export const useCoachAccess = (userId?: string | null) => {
  const [access, setAccess] = useState<CoachAccess>(DENIED);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!userId) {
      setAccess(DENIED);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setAccess(await fetchCoachAccess(userId));
    } catch (e: any) {
      setAccess(DENIED);
      setError(typeof e?.message === "string" ? e.message : "Could not check coach access");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useLoadEffect(reload);

  return { access, loading, error, reload };
};
