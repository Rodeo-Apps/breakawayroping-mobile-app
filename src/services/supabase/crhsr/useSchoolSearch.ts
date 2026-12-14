import { useCallback, useState } from "react";
import { searchSchools } from "./schoolsService";
import type { SchoolRecord, SchoolSearchParams, SchoolSearchResult } from "./types";
import { useLoadEffect } from "@/hooks/useLoadEffect";

export const useSchoolSearch = (initialParams: SchoolSearchParams = {}) => {
  const [params, setParams] = useState<SchoolSearchParams>(initialParams);
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSchools = useCallback(async (overrideParams?: SchoolSearchParams) => {
    const activeParams = { ...params, ...overrideParams };

    setLoading(true);
    setError(null);

    try {
      const result: SchoolSearchResult = await searchSchools(activeParams);
      setSchools(result.schools);
      setCount(result.count);
      setParams(activeParams);
    } catch (e: any) {
      setSchools([]);
      setCount(0);
      setError(
        typeof e?.message === "string"
          ? e.message
          : "Failed to load schools",
      );
    } finally {
      setLoading(false);
    }
  }, [params]);

  // First page of schools, loaded once on mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const loadInitial = useCallback(() => loadSchools(initialParams), []);
  useLoadEffect(loadInitial);

  return {
    schools,
    count,
    loading,
    error,
    params,
    setParams,
    reloadSchools: loadSchools,
  };
};
