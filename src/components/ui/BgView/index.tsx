import { ImageBackground, View } from "react-native";
import React from "react";
import { T_BG_VIEW } from "./types";

const BGView: React.FC<T_BG_VIEW> = ({ children, bgImg }) => {
  return (
    <ImageBackground
      source={bgImg}
      className="w-screen h-screen bg-center bg-no-repeat"
    >
      <View className="w-screen h-screen absolute inset-0 bg-black opacity-50" />
      {children}
    </ImageBackground>
  );
};

export default BGView;
