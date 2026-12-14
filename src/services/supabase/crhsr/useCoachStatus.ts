import { useCallback, useMemo, useState } from "react";
import { getMyStaffRoles } from "./coachService";
import type { MyStaffRole } from "./types";
import { useLoadEffect } from '@/hooks/useLoadEffect';

/**
 * Loads the current user's school staff roles and derives whether they are a
 * verified coach (of any school, or of a specific school when schoolId given).
 */
export const useCoachStatus = (schoolId?: string) => {
  const [roles, setRoles] = useState<MyStaffRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getMyStaffRoles();
      setRoles(data);
    } catch (e: any) {
      setRoles([]);
      setError(typeof e?.message === "string" ? e.message : "Failed to load coach status");
    } finally {
      setLoading(false);
    }
  }, []);

  useLoadEffect(reload);

  const isVerifiedCoach = useMemo(
    () => roles.some((r) => r.is_verified),
    [roles],
  );

  const isVerifiedForSchool = useMemo(
    () =>
      schoolId
        ? roles.some((r) => r.school_id === schoolId && r.is_verified)
        : false,
    [roles, schoolId],
  );

  const verifiedSchools = useMemo(
    () => roles.filter((r) => r.is_verified),
    [roles],
  );

  return {
    roles,
    verifiedSchools,
    isVerifiedCoach,
    isVerifiedForSchool,
    loading,
    error,
    reload,
  };
};
