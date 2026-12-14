import React, { useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { Button, Input, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useAuth } from "@/provider/AuthProvider";
import { useTrackScreenFocus } from "@/analytics";
import { useSponsoredSeats } from "@/services/supabase/useSponsoredSeats";
import { hasCoachTier } from "@/utils/premiumEntitlement";

const SponsorCodeScreen = () => {
  useTrackScreenFocus("sponsor_code");
  const { entitlement } = useAuth();
  const { redeemSponsorCode, busy } = useSponsoredSeats();
  const [code, setCode] = useState("");
  const [errorText, setErrorText] = useState<string | undefined>();

  const onRedeem = async () => {
    setErrorText(undefined);
    const result = await redeemSponsorCode(code);

    if (result.success) {
      setCode("");
      Alert.alert("Team created", result.message, [
        {
          text: "Open roster",
          onPress: () => {
            if (result.teamId) {
              router.push(`/team-analysis/${result.teamId}` as never);
            }
          },
        },
        { text: "OK" },
      ]);
      return;
    }

    setErrorText(result.message);
  };

  return (
    <ScreenWrapper withoutTPadding withoutBPadding>
      <ScrollView
        contentContainerClassName="px-5 py-6 gap-y-6 pb-10"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-y-2">
          <Typography.SubHeading1 className="text-primaryText">
            Redeem sponsor code
          </Typography.SubHeading1>
          <Typography.Body2 className="text-secondaryText">
            Coaches enter a one-time sponsor code to create a sponsored team and
            join code. Athletes redeem promo codes under Settings → Promo code,
            and join with the short code on the roster.
          </Typography.Body2>
        </View>

        {hasCoachTier(entitlement) ? (
          <View className="bg-background rounded-2xl p-4 gap-y-2">
            <Typography.SubHeading2 className="text-primaryText">
              Coach access is on
            </Typography.SubHeading2>
            <Typography.Body2 className="text-secondaryText">
              {entitlement.summary}. Share your join code from the roster so
              athletes can join.
            </Typography.Body2>
            {entitlement.team_id ? (
              <Button
                title="Open roster"
                onPress={() =>
                  router.push(`/team-analysis/${entitlement.team_id}` as never)
                }
              />
            ) : null}
          </View>
        ) : null}

        <Input
          label="Sponsor code"
          placeholder="BC-7KQ2-M4XR"
          value={code}
          onChangeText={(text) => {
            setCode(text.toUpperCase());
            if (errorText) setErrorText(undefined);
          }}
          errorText={errorText}
          inputProps={{
            autoCapitalize: "characters",
            autoCorrect: false,
            returnKeyType: "done",
            onSubmitEditing: () => {
              void onRedeem();
            },
          }}
        />

        <Button
          title="Redeem sponsor code"
          onPress={() => {
            void onRedeem();
          }}
          loading={busy}
        />

        <View className="bg-background-secondary rounded-2xl p-4 gap-y-2">
          <Typography.SubHeading2 className="text-primaryText">
            How it works
          </Typography.SubHeading2>
          <Typography.Body2 className="text-secondaryText">
            A sponsor code is a one-time key issued to a school or coach.
            Redeeming it creates the team. Athletes never enter that code — they
            join with the short join code on the roster.
          </Typography.Body2>
        </View>
      </ScrollView>
    </ScreenWrapper>
  );
};

export default SponsorCodeScreen;
