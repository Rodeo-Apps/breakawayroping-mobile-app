import React from "react";

export type T_ICON_TAB_OPTION = {
  value: string;
  renderIcon: (isActive: boolean) => React.ReactNode;
};

export type T_ICON_TABS = {
  options: T_ICON_TAB_OPTION[];
  selected: string;
  onChange: (value: string) => void;
};

