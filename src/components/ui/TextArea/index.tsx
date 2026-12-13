import React from "react";
import { TextInput, View } from "react-native";
import { Typography } from "@/utils/typography";
import type { T_TEXT_AREA } from "./types";
import { useCSSVariable } from "uniwind";
import {
  hasTextInputValue,
  nativeColor,
  NATIVE_PLACEHOLDER_COLOR,
  NATIVE_PRIMARY_COLOR,
  NATIVE_PRIMARY_TEXT_COLOR,
  textInputFontFamily,
} from "../Input/nativeTextInput";

const TextArea: React.FC<T_TEXT_AREA> = ({
  label,
  placeholder,
  value,
  onChangeText,
  errorText,
  inputProps,
}) => {
  const placeholderTextColor = nativeColor(
    useCSSVariable("--color-placeholderText"),
    NATIVE_PLACEHOLDER_COLOR,
  );
  const primaryTextColor = nativeColor(
    useCSSVariable("--color-primaryText"),
    NATIVE_PRIMARY_TEXT_COLOR,
  );
  const primaryColor = nativeColor(
    useCSSVariable("--color-primary"),
    NATIVE_PRIMARY_COLOR,
  );
  const hasValue = hasTextInputValue(value ?? inputProps?.value);

  return (
    <View className="gap-y-2">
      {label ? (
        <Typography.SubHeading2 className="text-primaryText">
          {label}
        </Typography.SubHeading2>
      ) : null}
      <View className="bg-background-secondary rounded-2xl border border-border px-4 py-3 min-h-[100px]">
        <TextInput
          {...inputProps}
          placeholder={placeholder}
          value={value}
          onChangeText={onChangeText}
          multiline
          textAlignVertical="top"
          placeholderTextColor={
            inputProps?.placeholderTextColor ?? placeholderTextColor
          }
          cursorColor={inputProps?.cursorColor ?? primaryColor}
          selectionColor={inputProps?.selectionColor ?? primaryColor}
          className="text-base leading-5 min-h-[88px]"
          style={[
            { color: primaryTextColor },
            textInputFontFamily(hasValue, "Poppins-Medium"),
            inputProps?.style,
          ]}
          includeFontPadding={false}
          underlineColorAndroid="transparent"
        />
      </View>
      {errorText ? (
        <Typography.Body2 className="text-danger">{errorText}</Typography.Body2>
      ) : null}
    </View>
  );
};

export default TextArea;
