import AsyncStorage from "@react-native-async-storage/async-storage";

export type T_RECENT_USER_SEARCH = {
  id: string;
  name: string | null;
  username?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

const STORAGE_KEY = "@barrel_connect/recent_user_searches";
const MAX_RECENT = 10;

export const loadRecentUserSearches = async (): Promise<T_RECENT_USER_SEARCH[]> => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T_RECENT_USER_SEARCH[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveRecentUserSearches = async (
  items: T_RECENT_USER_SEARCH[],
): Promise<void> => {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENT)));
};

export const addRecentUserSearch = async (
  user: T_RECENT_USER_SEARCH,
): Promise<T_RECENT_USER_SEARCH[]> => {
  const existing = await loadRecentUserSearches();
  const next = [user, ...existing.filter((item) => item.id !== user.id)].slice(
    0,
    MAX_RECENT,
  );
  await saveRecentUserSearches(next);
  return next;
};

export const clearRecentUserSearches = async (): Promise<void> => {
  await AsyncStorage.removeItem(STORAGE_KEY);
};
