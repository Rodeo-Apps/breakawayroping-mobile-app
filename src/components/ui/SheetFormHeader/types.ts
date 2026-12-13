import type { ReactNode } from "react";

export type T_SHEET_FORM_HEADER_PRIMARY = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
};

export type T_SHEET_FORM_HEADER = {
  title: string;
  /** Dismisses the sheet (X). */
  onClose: () => void;
  /** Pill button on the right (Save, Post, Publish, Add, …). */
  primaryAction?: T_SHEET_FORM_HEADER_PRIMARY;
  /** Shown on the right when there is no primary action (e.g. bookmark icon). */
  trailing?: ReactNode;
};
