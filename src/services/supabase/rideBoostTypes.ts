export const BOOST_REASON_CODES = [
  "vet_bills",
  "farrier",
  "gas_travel",
  "entry_fees",
  "feed_care",
  "equipment_tack",
  "general_support",
  "other",
] as const;

export type T_BOOST_REASON_CODE = (typeof BOOST_REASON_CODES)[number];

export type T_BOOST_PAYMENT_METHOD = "venmo" | "cashapp" | "paypal";

export type T_RIDE_BOOST = {
  id: string;
  fan_id: string;
  athlete_id: string;
  post_id: string | null;
  run_id: string | null;
  amount_cents: number;
  reason_code: T_BOOST_REASON_CODE;
  reason_note: string | null;
  payment_method: T_BOOST_PAYMENT_METHOD;
  status: string;
  disclaimer_ack: boolean;
  created_at: string;
};

export type T_BOOST_TOTALS = {
  boost_count: number;
  total_cents: number;
};

export type T_ATHLETE_PAYMENT_HANDLES = {
  venmo_handle: string | null;
  cashapp_tag: string | null;
  paypal_me_url: string | null;
  boosts_enabled: boolean;
};

export function boostReasonLabel(
  code: T_BOOST_REASON_CODE,
  horseName?: string | null,
): string {
  switch (code) {
    case "vet_bills":
      return horseName?.trim()
        ? `Vet bills for ${horseName.trim()}`
        : "Vet bills";
    case "farrier":
      return "Farrier / hoof care";
    case "gas_travel":
      return "Gas / travel to next event";
    case "entry_fees":
      return "Entry fees";
    case "feed_care":
      return "Feed & horse care";
    case "equipment_tack":
      return "Equipment / tack";
    case "general_support":
      return "General support";
    case "other":
      return "Other";
    default:
      return "General support";
  }
}
