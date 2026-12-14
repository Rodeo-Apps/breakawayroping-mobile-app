import React from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Button, Loader, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { useCoachAccess } from "@/services/supabase/team-analysis";
import type { Profile } from "@/types";

/**
 * Guards every Team AI Video Analysis screen.
 *
 * Two conditions, both enforced in the database as well: premium by any route
 * (purchase, promo, team code, lifetime), and a verified coach — school staff
 * who confirmed a school email, or a private trainer we approved.
 *
 * The previous version treated "owns a coaching team" as proof of being a
 * coach. Anyone can create a team, so that gated nothing. It also let riders
 * through to screens the database would then refuse.
 */

type GateNoticeProps = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

const GateNotice: React.FC<GateNoticeProps> = ({
  icon,
  title,
  body,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
}) => (
  <ScreenWrapper>
    <View className="flex-1 items-center justify-center px-8 gap-y-4">
      <View className="w-20 h-20 rounded-full bg-accent/10 items-center justify-center">
        <Ionicons name={icon} size={40} color="#d95796" />
      </View>
      <Typography.Heading3 className="text-primaryText text-center">
        {title}
      </Typography.Heading3>
      <Typography.Body1 className="text-secondaryText text-center">
        {body}
      </Typography.Body1>
      <View className="w-full mt-2 gap-y-3">
        <Button title={primaryLabel} onPress={onPrimary} />
        {secondaryLabel && onSecondary ? (
          <Button
            title={secondaryLabel}
            variant="outlined"
            onPress={onSecondary}
          />
        ) : null}
        <Pressable onPress={() => router.back()} className="items-center py-2">
          <Typography.Body2 className="text-secondaryText">Go back</Typography.Body2>
        </Pressable>
      </View>
    </View>
  </ScreenWrapper>
);

export const PremiumCoachGate: React.FC<{
  profile: Profile | null;
  children: React.ReactNode;
}> = ({ profile, children }) => {
  const { access, loading } = useCoachAccess(profile?.id);

  if (loading) {
    return (
      <ScreenWrapper>
        <Loader message="Checking access..." />
      </ScreenWrapper>
    );
  }

  if (!access.canUseCoachTools) {
    if (!access.isPremium) {
      return (
        <GateNotice
          icon="lock-closed"
          title="Premium feature"
          body="Team AI Video Analysis is part of Rodeo Apps Premium. Upgrade, redeem a promo code, or redeem a sponsor code if your program was issued one."
          primaryLabel="Promo code"
          onPrimary={() => router.push("/promo-code" as never)}
          secondaryLabel="Redeem sponsor code"
          onSecondary={() => router.push("/sponsor-code" as never)}
        />
      );
    }

    return access.pendingCredential ? (
      <GateNotice
        icon="hourglass-outline"
        title="Verification in review"
        body="Your coach application is with our team. We will let you know as soon as it is approved — usually within a couple of days."
        primaryLabel="Check your teams"
        onPrimary={() => router.push("/crhsr" as never)}
      />
    ) : (
      <GateNotice
        icon="shield-checkmark-outline"
        title="Coaches only"
        body="Team tools unlock when you redeem a sponsor code, or when you are a verified coach on a paid plan."
        primaryLabel="Redeem sponsor code"
        onPrimary={() => router.push("/sponsor-code" as never)}
      />
    );
  }

  return <>{children}</>;
};

export default PremiumCoachGate;
