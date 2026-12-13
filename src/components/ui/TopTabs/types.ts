export type T_TOP_TAB_OPTION = {
  label: string;
  value: string;
};

export type T_TOP_TABS = {
  options: T_TOP_TAB_OPTION[];
  selected: string;
  onChange: (value: string) => void;
};
