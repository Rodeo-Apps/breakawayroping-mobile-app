import type { ReactNode } from "react";
import type { T_SHEET_FORM_HEADER_PRIMARY } from "../SheetFormHeader/types";

export type T_KEYBOARD_AWARE_BOTTOM_SHEET = {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** iOS page sheet / Android full screen. Default is a bottom-anchored sheet. */
  presentation?: "bottom" | "page";
  primaryAction?: T_SHEET_FORM_HEADER_PRIMARY;
  /** Pinned below the scroll, still above the home indicator / nav bar. */
  footer?: ReactNode;
  /**
   * When false, children fill the sheet body (caller provides its own scroll).
   * Default true.
   */
  scroll?: boolean;
};
