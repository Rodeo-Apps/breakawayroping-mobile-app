import { Pressable } from "react-native";
import React from "react";
import { T_ROUNDED_BUTTON_ICON } from "./types";

const RoundedIconButton: React.FC<T_ROUNDED_BUTTON_ICON> = ({
  icon,
  onPress,
}) => {
  return (
    <Pressable
      onPress={onPress}
      className="w-14 h-14 rounded-full bg-primary items-center justify-center"
    >
      {icon}
    </Pressable>
  );
};

export default RoundedIconButton;
