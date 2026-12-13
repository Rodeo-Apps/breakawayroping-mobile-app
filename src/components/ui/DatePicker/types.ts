export type T_DATE_PICKER = {
  label?: string;
  placeholder?: string;
  value?: string;
  onChangeValue?: (value: string) => void;
  errorText?: string;
  minimumDate?: Date;
  maximumDate?: Date;
};
