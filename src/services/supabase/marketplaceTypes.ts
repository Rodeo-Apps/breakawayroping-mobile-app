export type T_MARKETPLACE_VIEW = "browse" | "my_listings" | "saved";

export type T_MARKETPLACE_CATEGORY =
  | "all"
  | "horse"
  | "saddle"
  | "tack"
  | "trailer"
  | "gear"
  | "apparel"
  | "other"
  // legacy value kept so pre-existing "service" listings remain filterable
  | "service";

export type T_MARKETPLACE_SORT = "newest" | "price_low" | "price_high";

export type T_MARKETPLACE_LISTING_CATEGORY =
  | "horse"
  | "saddle"
  | "tack"
  | "trailer"
  | "gear"
  | "apparel"
  | "other"
  | "service";

/**
 * How a sale is settled.
 * - "arrange_yourself": buyer & seller settle off-app (Venmo/PayPal/CashApp/
 *   Zelle/cash). No money moves through Barrel Connect. Used for horses/trailers.
 * - "stripe": in-app Stripe checkout for physical goods (tack/saddles/gear).
 */
export type T_MARKETPLACE_PAYMENT_TYPE = "arrange_yourself" | "stripe";

/** Off-app payment handles shown to buyers for "arrange_yourself" listings. */
export type T_MARKETPLACE_PAYMENT_HANDLES = {
  venmo?: string | null;
  paypal?: string | null;
  cashapp?: string | null;
  zelle?: string | null;
};

export type T_MARKETPLACE_LISTING_PROFILE = {
  id: string;
  name: string | null;
  avatar_url?: string | null;
};

export type T_MARKETPLACE_LISTING = {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: T_MARKETPLACE_LISTING_CATEGORY;
  price: number;
  condition?: string | null;
  /** Legacy rows may only have city/state */
  location_city?: string | null;
  location_state?: string | null;
  location_address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  contact_phone: boolean;
  contact_email: boolean;
  contact_message: boolean;
  /** How the sale is settled. Legacy rows default to "arrange_yourself". */
  payment_type: T_MARKETPLACE_PAYMENT_TYPE;
  /** Stripe listings only: split the processing fee 50/50 with the buyer. */
  fee_split: boolean;
  /** arrange_yourself listings only: off-app handles. */
  payment_handles: T_MARKETPLACE_PAYMENT_HANDLES | null;
  /** arrange_yourself listings only: seller accepts cash in person. */
  accepts_cash: boolean;
  /** Listing auto-expires 60 days after creation; renewable. */
  expires_at?: string | null;
  status: string;
  views_count: number;
  inquiries_count: number;
  created_at: string;
  profile: T_MARKETPLACE_LISTING_PROFILE | null;
  photos: { photo_url: string }[];
  is_saved: boolean;
};

export type T_CREATE_MARKETPLACE_LISTING_INPUT = {
  title: string;
  description: string;
  category: T_MARKETPLACE_LISTING_CATEGORY;
  price: number;
  condition?: string | null;
  location_address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  contact_phone: boolean;
  contact_email: boolean;
  contact_message: boolean;
  payment_type: T_MARKETPLACE_PAYMENT_TYPE;
  fee_split: boolean;
  payment_handles: T_MARKETPLACE_PAYMENT_HANDLES | null;
  accepts_cash: boolean;
};
