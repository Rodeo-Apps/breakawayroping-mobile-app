export type T_ATHLETE_SPONSOR = {
  id: string;
  athlete_id: string;
  sponsor_name: string;
  logo_url: string | null;
  description: string | null;
  website_url: string | null;
  sort_order: number;
  created_at: string;
};

export type T_SPONSOR_INQUIRY_STATUS = "new" | "read" | "archived";

export type T_SPONSOR_INQUIRY = {
  id: string;
  athlete_id: string;
  sender_id: string | null;
  business_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  message: string;
  disclaimer_ack: boolean;
  status: T_SPONSOR_INQUIRY_STATUS;
  created_at: string;
};
