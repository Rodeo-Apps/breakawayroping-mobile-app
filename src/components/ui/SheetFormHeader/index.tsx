import React from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Typography } from "@/utils/typography";
import type { T_SHEET_FORM_HEADER } from "./types";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Standard header for add / publish / save flows: close (X) in a light circle,
 * centered title, optional pill primary action (Save, Post, Publish, …).
 */
const SheetFormHeader: React.FC<T_SHEET_FORM_HEADER> = ({
  title,
  onClose,
  primaryAction,
  trailing,
}) => {
  const primaryText = useCSSVariable("--color-primaryText") as string;
  const onPrimary = useCSSVariable("--color-onPrimary") as string;
  const insets = useSafeAreaInsets();
  const disabled = primaryAction?.disabled || primaryAction?.loading;

  return (
    <View
      className="flex-row items-center px-4 py-3 border-b border-border bg-background"
      style={{ paddingTop: Platform.OS === "android" ? insets.top : 0 }}
    >
      <Pressable
        onPress={onClose}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Close"
        className="w-10 h-10 rounded-full bg-background-secondary items-center justify-center"
      >
        <Ionicons name="close" size={22} color={primaryText} />
      </Pressable>

      <View className="flex-1 min-w-0 px-2 items-center justify-center">
        <Typography.SubHeading1
          className="text-primaryText text-center font-poppins-semibold"
          textProps={{ numberOfLines: 1 }}
        >
          {title}
        </Typography.SubHeading1>
      </View>

      {primaryAction ? (
        <Pressable
          onPress={primaryAction.onPress}
          disabled={disabled}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={primaryAction.label}
          className={`min-w-[72px] rounded-full px-4 py-2.5 items-center justify-center bg-primary ${
            disabled ? "opacity-45" : "active:opacity-90"
          }`}
        >
          {primaryAction.loading ? (
            <ActivityIndicator size="small" color={onPrimary} />
          ) : (
            <Typography.SubHeading2
              className="text-onPrimary font-poppins-semibold"
              textProps={{ numberOfLines: 1 }}
            >
              {primaryAction.label}
            </Typography.SubHeading2>
          )}
        </Pressable>
      ) : trailing ? (
        <View className="min-w-[40px] items-end justify-center">
          {trailing}
        </View>
      ) : (
        <View className="w-10 h-10" />
      )}
    </View>
  );
};

export default SheetFormHeader;
