import type { ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";

export type T_SCROLLABLE_TAB_OPTION = {
  value: string;
  label: string;
  icon?: ComponentProps<typeof Ionicons>["name"];
};

export type T_SCROLLABLE_TABS = {
  options: T_SCROLLABLE_TAB_OPTION[];
  selected: string;
  onChange: (value: string) => void;
  className?: string;
};
