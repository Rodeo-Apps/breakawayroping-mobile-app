export type T_TRAINER_PROFILE = {
  name: string | null;
  avatar_url?: string | null;
};

export type T_TRAINER_SERVICE_ROW = {
  id: string;
  trainer_id?: string;
  service_name: string;
  description?: string | null;
  price: number;
  duration_minutes?: number | null;
  is_package: boolean;
  package_sessions?: number | null;
};

export type T_TRAINER_LIST_ROW = {
  id: string;
  user_id: string;
  business_name: string;
  specialties: string[];
  years_experience: number;
  location_city?: string | null;
  location_state?: string | null;
  hourly_rate?: number | null;
  rating: number;
  total_reviews: number;
  is_verified: boolean;
  bio?: string | null;
  accepts_beginners: boolean;
  profiles?: T_TRAINER_PROFILE | null;
  trainer_services?: T_TRAINER_SERVICE_ROW[] | null;
};
