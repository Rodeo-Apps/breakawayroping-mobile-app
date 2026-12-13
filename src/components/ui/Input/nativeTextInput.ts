import { Platform, type TextStyle } from "react-native";

export const NATIVE_PLACEHOLDER_COLOR = "#bcbcbc";
export const NATIVE_PRIMARY_TEXT_COLOR = "#000000";
export const NATIVE_PRIMARY_COLOR = "#52b2cf";

export function nativeColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("rgb(") ||
    trimmed.startsWith("rgba(")
  ) {
    return trimmed;
  }
  return fallback;
}

export function hasTextInputValue(value: unknown): boolean {
  return value != null && String(value).length > 0;
}

/** Android does not paint placeholders when a custom font is set on an empty TextInput. */
export function textInputFontFamily(
  hasValue: boolean,
  fontFamily: string,
): TextStyle | undefined {
  if (Platform.OS === "android" && !hasValue) {
    return undefined;
  }
  return { fontFamily };
}
