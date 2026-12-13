import type { T_HAULER_ROW } from "@/services/supabase/haulingTypes";

export type T_HAULER_CARD = {
  hauler: T_HAULER_ROW;
  onPress: () => void;
  onLongPress?: () => void;
};
