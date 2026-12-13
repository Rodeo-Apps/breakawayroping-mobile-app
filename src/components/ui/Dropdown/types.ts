import React from "react";

export type T_DROPDOWN_OPTION = {
  label: string;
  value: string;
};

export type T_DROPDOWN = {
  label?: string;
  placeholder?: string;
  value?: string | string[];
  onChangeValue?: (value: string | string[]) => void;
  options: T_DROPDOWN_OPTION[];
  multiSelect?: boolean;
  icon?: React.ReactNode;
  errorText?: string;
};
