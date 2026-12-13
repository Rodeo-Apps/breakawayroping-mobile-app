import type { TextInputProps } from "react-native";

export type T_TEXT_AREA = {
  label?: string;
  placeholder?: string;
  value?: string;
  onChangeText?: (text: string) => void;
  errorText?: string;
  /** Extra TextInput props (e.g. maxLength, autoCapitalize). Multiline is always on. */
  inputProps?: Omit<TextInputProps, "multiline" | "onChangeText" | "value" | "placeholder">;
};
