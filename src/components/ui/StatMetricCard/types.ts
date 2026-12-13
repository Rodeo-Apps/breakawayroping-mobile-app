import type { ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";

export type T_STAT_METRIC_CARD = {
  icon: ComponentProps<typeof Ionicons>["name"];
  iconColor: string;
  value: string;
  label: string;
};
