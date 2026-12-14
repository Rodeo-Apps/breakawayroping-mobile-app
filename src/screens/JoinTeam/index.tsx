import React, { useCallback, useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Input, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useTrackScreenFocus } from "@/analytics";
import {
  useSponsoredSeats,
  type SponsoredMembership,
} from "@/services/supabase/useSponsoredSeats";
import { showAlert } from "@/utils/toast";

const JoinTeamScreen = () => {
  useTrackScreenFocus("join_team");
  const { joinTeam, leaveTeam, listMemberships, busy } = useSponsoredSeats();
  const [code, setCode] = useState("");
  const [errorText, setErrorText] = useState<string | undefined>();
  const [memberships, setMemberships] = useState<SponsoredMembership[]>([]);

  const loadMemberships = useCallback(async () => {
    try {
      setMemberships(await listMemberships());
    } catch {
      setMemberships([]);
    }
  }, [listMemberships]);

  useFocusEffect(
    useCallback(() => {
      void loadMemberships();
    }, [loadMemberships]),
  );

  const onJoin = async () => {
    setErrorText(undefined);
    const result = await joinTeam(code);
    if (!result.success) {
      setErrorText(result.message);
      return;
    }
    setCode("");
    Alert.alert("You're on the team", result.message);
    await loadMemberships();
  };

  const onLeave = (row: SponsoredMembership) => {
    Alert.alert(
      `Leave ${row.team_name}?`,
      row.consumes_seat
        ? "Your sponsored premium ends when you leave. Your account, runs, and history stay yours."
        : "You'll leave the roster. Your own subscription does not change.",
      [
        { text: "Stay", style: "cancel" },
        {
          text: "Leave team",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await leaveTeam(row.team_id, row.team_name);
                showAlert(`You left ${row.team_name}`, "success");
                await loadMemberships();
              } catch (error) {
                showAlert(
                  error instanceof Error ? error.message : "Could not leave the team.",
                  "error",
                );
              }
            })();
          },
        },
      ],
    );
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
            Join a team
          </Typography.SubHeading1>
          <Typography.Body2 className="text-secondaryText">
            Enter the join code your coach shared. This is your account — the
            coach never holds your login.
          </Typography.Body2>
        </View>

        <Input
          label="Join code"
          placeholder="7KQ2M4"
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
              void onJoin();
            },
          }}
        />

        <Button title="Join team" onPress={() => void onJoin()} loading={busy} />

        {memberships.length > 0 ? (
          <View className="gap-y-3">
            <Typography.SubHeading2 className="text-primaryText">
              Your teams
            </Typography.SubHeading2>
            {memberships.map((row) => (
              <View key={row.membership_id} className="bg-background rounded-2xl p-4 gap-y-2">
                <Typography.SubHeading2 className="text-primaryText">
                  {row.team_name}
                </Typography.SubHeading2>
                <Typography.Caption1 className="text-secondaryText">
                  {row.coach_name ? `Coach ${row.coach_name}` : "Coach"}
                  {row.consumes_seat ? " · sponsored seat" : " · on your own plan"}
                </Typography.Caption1>
                <Pressable
                  onPress={() => onLeave(row)}
                  className="flex-row items-center gap-x-2 py-1"
                  hitSlop={8}
                >
                  <Ionicons name="exit-outline" size={16} color="#ef4444" />
                  <Typography.Body2 className="text-secondaryText">Leave team</Typography.Body2>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <View className="bg-background-secondary rounded-2xl p-4 gap-y-2">
          <Typography.SubHeading2 className="text-primaryText">
            Coaches
          </Typography.SubHeading2>
          <Typography.Body2 className="text-secondaryText">
            Sponsor codes are redeemed under Settings → Sponsor code. That
            creates the team and the join code athletes type here.
          </Typography.Body2>
          <Pressable onPress={() => router.push("/sponsor-code" as never)}>
            <Typography.Body2 className="text-primary">Redeem a sponsor code</Typography.Body2>
          </Pressable>
        </View>
      </ScrollView>
    </ScreenWrapper>
  );
};

export default JoinTeamScreen;
