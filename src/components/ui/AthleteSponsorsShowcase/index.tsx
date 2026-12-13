import React from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Button } from "@/components";
import SponsorLogoCard from "@/components/ui/SponsorLogoCard";
import { Typography } from "@/utils/typography";
import { formatUsdFromCents } from "@/utils/currency";
import { useAthleteSponsors } from "@/services/supabase/useAthleteSponsors";
import { useRideBoosts } from "@/services/supabase/useRideBoosts";
import { useAthletePaymentHandles } from "@/services/supabase/useAthletePaymentHandles";
import {
  displayHandle,
  hasAnyPaymentHandle,
  openOrSharePaymentLink,
  paymentDeepLink,
} from "@/utils/paymentHandles";
import type { T_BOOST_PAYMENT_METHOD } from "@/services/supabase/rideBoostTypes";
import type { T_ATHLETE_SPONSORS_SHOWCASE } from "./types";

const PAYMENT_METHODS: { method: T_BOOST_PAYMENT_METHOD; label: string }[] = [
  { method: "venmo", label: "Venmo" },
  { method: "cashapp", label: "Cash App" },
  { method: "paypal", label: "PayPal" },
];

const AthleteSponsorsShowcase: React.FC<T_ATHLETE_SPONSORS_SHOWCASE> = ({
  athleteId,
  athleteName,
}) => {
  const primary = useCSSVariable("--color-primary") as string;
  const { sponsors } = useAthleteSponsors(athleteId);
  const { athleteTotals } = useRideBoosts(athleteId);
  const { handles } = useAthletePaymentHandles(athleteId);
  const boostsEnabled = Boolean(handles?.boosts_enabled);
  const showHandles = hasAnyPaymentHandle(handles);

  return (
    <View className="bg-background-secondary p-4 rounded-2xl gap-y-3">
      <View className="flex-row items-center justify-between gap-x-3">
        <Typography.SubHeading2 className="text-primaryText">
          Sponsors
        </Typography.SubHeading2>
        {athleteTotals.boost_count > 0 ? (
          <Typography.Caption1 className="text-secondaryText">
            {athleteTotals.boost_count} boost
            {athleteTotals.boost_count === 1 ? "" : "s"} ·{" "}
            {formatUsdFromCents(athleteTotals.total_cents)} declared by fans
          </Typography.Caption1>
        ) : null}
      </View>

      {sponsors.length === 0 ? (
        <Typography.Body2 className="text-secondaryText">
          {athleteName} hasn't listed public sponsors yet.
        </Typography.Body2>
      ) : (
        <View className="gap-y-2">
          {sponsors.map((sponsor) => (
            <SponsorLogoCard
              key={sponsor.id}
              name={sponsor.sponsor_name}
              logoUrl={sponsor.logo_url}
              description={sponsor.description}
              websiteUrl={sponsor.website_url}
            />
          ))}
        </View>
      )}

      {showHandles && handles ? (
        <View className="gap-y-2">
          <Typography.Caption1 className="text-secondaryText">
            Pay {athleteName} directly
          </Typography.Caption1>
          {PAYMENT_METHODS.map(({ method, label }) => {
            const handle = displayHandle(method, handles);
            if (!handle) return null;
            const url = paymentDeepLink(method, handles);
            return (
              <Pressable
                key={method}
                onPress={() => {
                  if (url) void openOrSharePaymentLink(url, handle);
                }}
                className="flex-row items-center gap-x-3 p-3 rounded-2xl border border-border bg-background-secondary"
              >
                <Ionicons
                  name={
                    method === "paypal"
                      ? "logo-paypal"
                      : method === "cashapp"
                        ? "cash-outline"
                        : "phone-portrait-outline"
                  }
                  size={18}
                  color={primary}
                />
                <View className="flex-1">
                  <Typography.Body2 className="text-primaryText">
                    {label}
                  </Typography.Body2>
                  <Typography.Caption1 className="text-secondaryText">
                    {handle}
                  </Typography.Caption1>
                </View>
                <Ionicons name="open-outline" size={16} color={primary} />
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View className="gap-y-2">
        {boostsEnabled ? (
          <Button
            title={`Boost ${athleteName}`}
            onPress={() => router.push(`/boost/${athleteId}`)}
          />
        ) : (
          <Typography.Caption1 className="text-secondaryText">
            This athlete hasn't set up their payment info yet.
          </Typography.Caption1>
        )}
        <Button
          title="Become a Sponsor"
          variant="outlined"
          onPress={() => router.push(`/sponsor-inquiry/${athleteId}`)}
        />
      </View>
    </View>
  );
};

export default AthleteSponsorsShowcase;
