import type { T_MY_EVENT_ENTRY } from "@/services/supabase/useMyEventEntries";

export type T_EVENT_ENTRY_CARD = {
  entry: T_MY_EVENT_ENTRY;
  onPress?: () => void;
};
