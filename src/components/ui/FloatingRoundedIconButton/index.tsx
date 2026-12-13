import React from "react";
import { Pressable } from "react-native";
import { T_FLOATING_ROUNDED_ICON_BUTTON } from "./types";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const FloatingRoundedIconButton: React.FC<T_FLOATING_ROUNDED_ICON_BUTTON> = ({
  icon,
  onPress,
  className,
  accessibilityLabel = "Floating Action Button",
}) => {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className={`absolute right-5 bottom-7 w-14 h-14 rounded-full bg-primary items-center justify-center ${className ?? ""}`}
      style={{ bottom: insets.bottom + 16 }}
    >
      {icon}
    </Pressable>
  );
};

export default FloatingRoundedIconButton;
