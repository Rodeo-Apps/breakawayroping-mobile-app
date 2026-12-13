import React from "react";
import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Typography } from "@/utils/typography";
import type { T_EVENT_ENTRY_CARD } from "./types";

const formatUsd = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(cents / 100);

const formatEntryDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const statusPill = (status: string): { wrap: string; text: string } => {
  switch (status) {
    case "confirmed":
      return {
        wrap: "bg-emerald-500/15",
        text: "text-emerald-800",
      };
    case "pending_payment":
      return {
        wrap: "bg-amber-500/15",
        text: "text-amber-900",
      };
    case "cancelled":
    case "refunded":
      return { wrap: "bg-red-500/10", text: "text-red-800" };
    default:
      return {
        wrap: "bg-background",
        text: "text-secondaryText",
      };
  }
};

const humanStatus = (status: string) =>
  status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const EventEntryCard: React.FC<T_EVENT_ENTRY_CARD> = ({ entry, onPress }) => {
  const secondary = useCSSVariable("--color-secondaryText") as string;
  const primary = useCSSVariable("--color-primary") as string;
  const pill = statusPill(entry.registration_status);
  const eventName =
    entry.event?.event_name?.trim() || "Event";
  const location = entry.event?.location_name?.trim();
  const eventDate = entry.event?.start_date
    ? formatEntryDate(entry.event.start_date)
    : null;

  const inner = (
    <>
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1 min-w-0">
          <Typography.SubHeading2
            className="text-primaryText"
            textProps={{ numberOfLines: 2 }}
          >
            {eventName}
          </Typography.SubHeading2>
          {location ? (
            <Typography.Caption1
              className="text-secondaryText mt-0.5"
              textProps={{ numberOfLines: 2 }}
            >
              {location}
            </Typography.Caption1>
          ) : null}
        </View>
        <View className={`px-2.5 py-1 rounded-full shrink-0 ${pill.wrap}`}>
          <Typography.Caption1
            className={`font-poppins-medium capitalize ${pill.text}`}
          >
            {humanStatus(entry.registration_status)}
          </Typography.Caption1>
        </View>
      </View>

      <View className="flex-row flex-wrap gap-x-4 gap-y-2 mt-3">
        <View className="flex-row items-center gap-1.5">
          <Ionicons name="ribbon-outline" size={16} color={primary} />
          <Typography.Caption1 className="text-secondaryText">
            {entry.horse_name}
          </Typography.Caption1>
        </View>
        <View className="flex-row items-center gap-1.5">
          <Ionicons name="git-branch-outline" size={16} color={secondary} />
          <Typography.Caption1
            className="text-secondaryText capitalize"
            textProps={{ numberOfLines: 1 }}
          >
            {entry.division.replace(/,/g, ", ")}
          </Typography.Caption1>
        </View>
      </View>

      <View className="flex-row items-center justify-between mt-3 pt-3 border-t border-border">
        <Typography.Caption1 className="text-secondaryText">
          {eventDate ? `Event · ${eventDate}` : `Registered ${formatEntryDate(entry.created_at)}`}
        </Typography.Caption1>
        <Typography.SubHeading2 className="text-primaryText">
          {formatUsd(entry.total_amount_cents)}
        </Typography.SubHeading2>
      </View>
    </>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        className="bg-background-secondary rounded-2xl border border-border p-4 mb-3 active:opacity-90"
      >
        {inner}
      </Pressable>
    );
  }

  return (
    <View className="bg-background-secondary rounded-2xl border border-border p-4 mb-3">
      {inner}
    </View>
  );
};

export default EventEntryCard;
