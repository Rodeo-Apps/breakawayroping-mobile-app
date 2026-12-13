import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { filterByUserId } from "@/utils/blockFilter";
import {
  addRecentUserSearch,
  clearRecentUserSearches,
  loadRecentUserSearches,
  T_RECENT_USER_SEARCH,
} from "@/utils/userSearchHistory";

export type T_USER_SEARCH_RESULT = T_RECENT_USER_SEARCH;

const MIN_QUERY_LENGTH = 2;
const SEARCH_DEBOUNCE_MS = 300;

const escapeIlikePattern = (value: string) =>
  value.replace(/[%_\\]/g, (char) => `\\${char}`);

export const useUserSearch = () => {
  const { profile } = useAuth();
  const { isHidden } = useBlockedUsersContext();
  const viewerId = profile?.id;

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<T_USER_SEARCH_RESULT[]>([]);
  const [recentSearches, setRecentSearches] = useState<T_USER_SEARCH_RESULT[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingRecent, setLoadingRecent] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshRecent = useCallback(async () => {
    setLoadingRecent(true);
    try {
      const items = await loadRecentUserSearches();
      setRecentSearches(
        filterByUserId(items, (row) => row.id, isHidden),
      );
    } finally {
      setLoadingRecent(false);
    }
  }, [isHidden]);

  useEffect(() => {
    void refreshRecent();
  }, [refreshRecent]);

  const runSearch = useCallback(
    async (searchText: string) => {
      const trimmed = searchText.trim();
      if (!viewerId || trimmed.length < MIN_QUERY_LENGTH) {
        setResults([]);
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const pattern = `%${escapeIlikePattern(trimmed)}%`;
        const select =
          "id, name, avatar_url, username, email" as const;

        const [byName, byEmail] = await Promise.all([
          supabase
            .from("profiles")
            .select(select)
            .neq("id", viewerId)
            .ilike("name", pattern)
            .order("name")
            .limit(25),
          supabase
            .from("profiles")
            .select(select)
            .neq("id", viewerId)
            .ilike("email", pattern)
            .order("name")
            .limit(25),
        ]);

        if (byName.error) throw byName.error;
        if (byEmail.error) throw byEmail.error;

        const merged = new Map<string, T_USER_SEARCH_RESULT>();
        [...(byName.data || []), ...(byEmail.data || [])].forEach((row) => {
          merged.set(row.id, row as T_USER_SEARCH_RESULT);
        });

        setResults(
          filterByUserId(Array.from(merged.values()), (row) => row.id, isHidden),
        );
      } catch (e: unknown) {
        const message =
          e && typeof e === "object" && "message" in e && typeof e.message === "string"
            ? e.message
            : "Search failed";
        setError(message);
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [viewerId, isHidden],
  );

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    debounceRef.current = setTimeout(() => {
      void runSearch(trimmed);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, runSearch]);

  const recordRecentAndOpen = useCallback(
    async (user: T_USER_SEARCH_RESULT) => {
      const next = await addRecentUserSearch(user);
      setRecentSearches(filterByUserId(next, (row) => row.id, isHidden));
    },
    [isHidden],
  );

  const clearRecent = useCallback(async () => {
    await clearRecentUserSearches();
    setRecentSearches([]);
  }, []);

  const trimmedQuery = query.trim();
  const showResults = trimmedQuery.length >= MIN_QUERY_LENGTH;

  return {
    query,
    setQuery,
    results,
    recentSearches,
    loading,
    loadingRecent,
    error,
    showResults,
    minQueryLength: MIN_QUERY_LENGTH,
    recordRecentAndOpen,
    clearRecent,
    refreshRecent,
  };
};
