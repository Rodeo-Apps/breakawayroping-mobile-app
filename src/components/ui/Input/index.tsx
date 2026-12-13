import { Platform, Pressable, TextInput, View } from "react-native";
import React, { useState } from "react";
import { T_INPUT } from "./types";
import { Typography } from "@/utils/typography";
import { Feather } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import {
  hasTextInputValue,
  nativeColor,
  NATIVE_PLACEHOLDER_COLOR,
  NATIVE_PRIMARY_COLOR,
  NATIVE_PRIMARY_TEXT_COLOR,
  textInputFontFamily,
} from "./nativeTextInput";

const Input: React.FC<T_INPUT> = ({
  label,
  placeholder,
  value,
  onChangeText,
  isPassword,
  icon,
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
  const [showPassword, setPassword] = useState<boolean>(false);
  const hasValue = hasTextInputValue(value ?? inputProps?.value);

  return (
    <View className="gap-y-2">
      {label && (
        <Typography.SubHeading2 className="text-primaryText">
          {label}
        </Typography.SubHeading2>
      )}
      <View className="flex-row items-center bg-background-secondary rounded-full px-4 gap-x-3 h-14">
        {icon}
        <TextInput
          placeholder={placeholder}
          value={value}
          onChangeText={onChangeText}
          autoComplete="off"
          autoCapitalize="none"
          secureTextEntry={isPassword && !showPassword}
          {...inputProps}
          cursorColor={inputProps?.cursorColor ?? primaryColor}
          selectionColor={inputProps?.selectionColor ?? primaryColor}
          placeholderTextColor={
            inputProps?.placeholderTextColor ?? placeholderTextColor
          }
          className="flex-1 text-base"
          style={[
            {
              color: primaryTextColor,
              paddingVertical: 0,
            },
            textInputFontFamily(hasValue, "Poppins-Medium"),
            Platform.OS === "android" ? { textAlignVertical: "center" } : null,
            inputProps?.style,
          ]}
          includeFontPadding={false}
          underlineColorAndroid="transparent"
        />
        {isPassword && (
          <Pressable onPress={() => setPassword(!showPassword)}>
            <Feather
              name={showPassword ? "eye-off" : "eye"}
              size={24}
              color={placeholderTextColor}
            />
          </Pressable>
        )}
      </View>
      {errorText && (
        <Typography.Body2 className="text-danger">{errorText}</Typography.Body2>
      )}
    </View>
  );
};

export default Input;
