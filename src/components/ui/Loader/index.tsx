import React from "react";
import { ActivityIndicator, View } from "react-native";
import { Typography } from "@/utils/typography";
import { T_LOADER } from "./types";

const Loader: React.FC<T_LOADER> = ({ message = "Loading...", className }) => {
  return (
    <View
      className={`flex-1 py-6 items-center justify-center gap-y-2 ${className ?? ""}`}
    >
      <ActivityIndicator size="small" color="#52b2cf" />
      {message ? (
        <Typography.Body2 className="text-primary">{message}</Typography.Body2>
      ) : null}
    </View>
  );
};

export default Loader;
