import { ActivityIndicator, Pressable, Text } from "react-native";
import React from "react";
import { T_BUTTON } from "./types";
import { useCSSVariable } from "uniwind";

const Button: React.FC<T_BUTTON> = ({
  title,
  onPress,
  variant = "primary",
  loading = false,
}) => {
  const primaryColor = useCSSVariable("--color-primary") as string;
  const onPrimaryColor = useCSSVariable("--color-onPrimary") as string;

  const getButtonStyle = () => {
    switch (variant) {
      case "primary":
        return "bg-primary";
      case "secondary":
        return "bg-accent";
      case "outlined":
        return "bg-transparent";
    }
  };

  const getButtonTextStyle = () => {
    switch (variant) {
      case "primary":
        return "text-onPrimary";
      case "secondary":
        return "text-onAccent";
      case "outlined":
        return "text-primary";
    }
  };

  const getSpinnerColor = () => {
    switch (variant) {
      case "outlined":
        return primaryColor;
      default:
        return onPrimaryColor;
    }
  };

  return (
    <Pressable
      onPress={loading ? undefined : onPress}
      disabled={loading}
      className={`flex-row items-center justify-center px-4 h-14 rounded-full ${getButtonStyle()}`}
    >
      {loading ? (
        <ActivityIndicator size="small" color={getSpinnerColor()} />
      ) : (
        <Text className={`text-lg font-ubuntu-medium ${getButtonTextStyle()}`}>
          {title}
        </Text>
      )}
    </Pressable>
  );
};

export default Button;
