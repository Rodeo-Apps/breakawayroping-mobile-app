export type T_EMERGENCY_CONTACT_ROW = {
  id: string;
  user_id: string;
  contact_name: string;
  relationship: string | null;
  phone_number: string;
  email: string | null;
  is_primary: boolean;
  contact_type: string;
};

export type T_EMERGENCY_ALERT_ROW = {
  id: string;
  user_id: string;
  alert_type: string;
  alert_status: string;
  location_address: string | null;
  user_message: string | null;
  created_at: string;
};
