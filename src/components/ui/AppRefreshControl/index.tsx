import React from "react";
import { RefreshControl } from "react-native";
import { useCSSVariable } from "uniwind";
import type { T_APP_REFRESH_CONTROL_PROPS } from "./types";

/**
 * App-wide pull-to-refresh: uses `--color-primary` for tint (iOS) and spinner colors (Android)
 * unless overridden.
 */
const AppRefreshControl: React.FC<T_APP_REFRESH_CONTROL_PROPS> = (props) => {
  const primary =
    (useCSSVariable("--color-primary") as string) || "#3b82f6";
  const { tintColor, colors, ...rest } = props;

  return (
    <RefreshControl
      {...rest}
      tintColor={tintColor ?? primary}
      colors={colors ?? [primary]}
    />
  );
};

export default AppRefreshControl;
