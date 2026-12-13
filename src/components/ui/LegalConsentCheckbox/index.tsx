import React from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { LEGAL_URLS } from "@/constants/legalUrls";
import { Typography } from "@/utils/typography";
import type { T_LegalConsentCheckbox } from "./types";

const openUrl = (url: string) => {
  void Linking.openURL(url);
};

const LegalConsentCheckbox: React.FC<T_LegalConsentCheckbox> = ({
  checked,
  onToggle,
  errorText,
}) => {
  const primaryColor = useCSSVariable("--color-primary") as string;
  const secondaryTextColor = useCSSVariable("--color-secondaryText") as string;

  return (
    <View className="gap-y-2">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        className="flex-row gap-x-3 items-start"
        onPress={onToggle}
      >
        <Ionicons
          name={checked ? "checkbox" : "square-outline"}
          size={22}
          color={checked ? primaryColor : secondaryTextColor}
          style={{ marginTop: 1 }}
        />
        <Text className="flex-1 text-sm font-oxygen-regular text-secondaryText">
          By continuing, you agree to our{" "}
          <Text
            className="text-primary underline"
            onPress={() => openUrl(LEGAL_URLS.termsOfUse)}
          >
            Terms of Use
          </Text>{" "}
          and{" "}
          <Text
            className="text-primary underline"
            onPress={() => openUrl(LEGAL_URLS.privacyPolicy)}
          >
            Privacy Policy
          </Text>
          .
        </Text>
      </Pressable>

      {/* <View className="flex-row flex-wrap gap-x-4 pl-8">
        <Typography.Caption1
          className="text-primary underline"
          textProps={{
            onPress: () => openUrl(LEGAL_URLS.privacyPolicy),
          }}
        >
          Privacy Policy
        </Typography.Caption1>
        <Typography.Caption1
          className="text-primary underline"
          textProps={{
            onPress: () => openUrl(LEGAL_URLS.termsOfUse),
          }}
        >
          Terms of Service
        </Typography.Caption1>
      </View> */}

      {!!errorText && (
        <Typography.Caption1 className="text-danger pl-8">
          {errorText}
        </Typography.Caption1>
      )}
    </View>
  );
};

export default LegalConsentCheckbox;
