import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";
import { Button } from "@/components";
import { Typography } from "@/utils/typography";
import type { T_TRANSPORT_TRIP_CARD } from "./types";
import { tripEndpointLabel } from "@/utils/tripLabels";

const formatPrice = (cents: number) =>
  `$${(cents / 100).toFixed(0)}`;

const TransportTripCard: React.FC<T_TRANSPORT_TRIP_CARD> = ({
  trip,
  showRequestButton,
  onRequestToJoin,
  onDirections,
}) => {
  const secondary = useCSSVariable("--color-secondaryText") as string;
  const primary = useCSSVariable("--color-primary") as string;

  const dateLabel = new Date(trip.travel_date).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <View className="bg-background-secondary rounded-2xl border border-border p-4 mb-3">
      <View className="flex-row items-stretch justify-between gap-2">
        <View className="flex-1 flex-row items-center gap-2 min-w-0">
          <Ionicons name="location" size={20} color={primary} />
          <View className="flex-1 min-w-0">
            <Typography.SubHeading2
              className="text-primaryText"
              textProps={{ numberOfLines: 2 }}
            >
              {tripEndpointLabel(trip, "origin")}
            </Typography.SubHeading2>
          </View>
        </View>
        <View className="justify-center px-1">
          <Ionicons name="arrow-forward" size={18} color={secondary} />
        </View>
        <View className="flex-1 flex-row items-center gap-2 min-w-0 justify-end">
          <View className="items-end min-w-0 flex-1">
            <Typography.SubHeading2
              className="text-primaryText text-right"
              textProps={{ numberOfLines: 2 }}
            >
              {tripEndpointLabel(trip, "destination")}
            </Typography.SubHeading2>
          </View>
          <Ionicons name="location" size={20} color="#ef4444" />
        </View>
      </View>

      <View className="mt-3 gap-2">
        <View className="flex-row items-center gap-2">
          <Ionicons name="calendar-outline" size={16} color={secondary} />
          <Typography.Body2 className="text-secondaryText">
            {dateLabel}
            {trip.departure_time ? ` · ${trip.departure_time}` : ""}
          </Typography.Body2>
        </View>
        <View className="flex-row items-center gap-2">
          <Ionicons name="people-outline" size={16} color={secondary} />
          <Typography.Body2 className="text-secondaryText">
            {trip.available_spots} of {trip.total_spots} spots available
          </Typography.Body2>
        </View>
        {trip.price_per_horse_cents > 0 ? (
          <View className="flex-row items-center gap-2">
            <Ionicons name="cash-outline" size={16} color={secondary} />
            <Typography.Body2 className="text-secondaryText">
              {formatPrice(trip.price_per_horse_cents)} per horse
            </Typography.Body2>
          </View>
        ) : null}
        {trip.trailer_type ? (
          <Typography.Caption1 className="text-secondaryText capitalize">
            Trailer: {trip.trailer_type}
          </Typography.Caption1>
        ) : null}
      </View>

      <View className="flex-row items-center gap-2 mt-3 pt-3 border-t border-border">
        <Typography.Caption1 className="text-secondaryText">Driver</Typography.Caption1>
        <Typography.Body2 className="text-primaryText font-medium">
          {trip.driver?.name ?? "Unknown"}
        </Typography.Body2>
      </View>

      {trip.notes ? (
        <Typography.Caption1
          className="text-secondaryText mt-2"
          textProps={{ numberOfLines: 3 }}
        >
          {trip.notes}
        </Typography.Caption1>
      ) : null}

      <View className="flex-row flex-wrap gap-2 mt-4">
        <Pressable
          onPress={onDirections}
          className="flex-row items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 active:opacity-80"
        >
          <Ionicons name="navigate" size={18} color="#10b981" />
          <Typography.Caption1 className="text-emerald-600 font-medium">
            Directions
          </Typography.Caption1>
        </Pressable>
        {showRequestButton && onRequestToJoin ? (
          <View className="flex-1 min-w-[120px]">
            <Button title="Request to join" onPress={onRequestToJoin} />
          </View>
        ) : null}
      </View>
    </View>
  );
};

export default TransportTripCard;
