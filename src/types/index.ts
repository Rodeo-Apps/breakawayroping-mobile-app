export interface Profile {
  id: string;
  email: string;
  name?: string;
  avatar_url?: string;
  is_premium: boolean;
  premium_expires_at?: string;
  has_lifetime_access?: boolean;
  promo_expires_at?: string;
  preferred_time_division?: '1D' | '2D' | '3D' | '4D' | '5D';
  created_at: string;
}

export interface Run {
  id: string;
  user_id: string;
  time: number;
  date: string;
  notes?: string;
  video_url?: string;
  time_division?: '1D' | '2D' | '3D' | '4D' | '5D';
  event_id?: string;
  event_fastest_time?: number;
  created_at: string;
}

export interface RodeoEvent {
  id: string;
  name: string;
  location: string;
  date: string;
  description?: string;
  latitude?: number;
  longitude?: number;
  entry_fee?: number;
  created_at: string;
}

export interface CommunityPost {
  id: string;
  user_id: string;
  content: string;
  post_type: 'discussion' | 'run_share' | 'question' | 'tip';
  image_urls?: string[];
  created_at: string;
  profiles?: Profile;
  likes_count?: number;
  comments_count?: number;
}

export interface Horse {
  id: string;
  user_id: string;
  name: string;
  breed?: string;
  age?: number;
  description?: string;
  price?: number;
  listing_type: 'sale' | 'lease';
  image_urls?: string[];
  created_at: string;
}

export interface TrainingVideo {
  id: string;
  title: string;
  description?: string;
  video_url: string;
  thumbnail_url?: string;
  video_provider: 'youtube' | 'vimeo' | 's3' | 'other';
  video_duration_seconds?: number;
  coach_id?: string;
  coach_name?: string;
  category: string;
  tags?: string[];
  difficulty_level: 'beginner' | 'intermediate' | 'advanced' | 'pro';
  is_premium: boolean;
  is_published: boolean;
  view_count: number;
  average_rating: number;
  rating_count: number;
  created_at: string;
}

export interface VideoView {
  id: string;
  video_id: string;
  user_id: string;
  watch_duration_seconds: number;
  completed: boolean;
  last_position_seconds: number;
  rating?: number;
  review_text?: string;
  created_at: string;
}

export interface CoachingSession {
  id: string;
  coach_id: string;
  title: string;
  description?: string;
  session_type: 'live' | 'recorded' | 'group' | 'one-on-one';
  duration_minutes: number;
  price_cents: number;
  max_participants: number;
  current_participants: number;
  session_date?: string;
  location?: string;
  is_online: boolean;
  meeting_url?: string;
  recording_url?: string;
  is_available: boolean;
  created_at: string;
}

export interface CoachingBooking {
  id: string;
  session_id: string;
  user_id: string;
  booking_status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'refunded';
  payment_id?: string;
  stripe_payment_intent_id?: string;
  amount_paid_cents: number;
  participant_notes?: string;
  coach_notes?: string;
  rating?: number;
  feedback?: string;
  attended: boolean;
  booked_at: string;
  confirmed_at?: string;
  cancelled_at?: string;
  created_at: string;
}

export interface EventParticipant {
  id: string;
  event_id: string;
  rider_name: string;
  horse_name?: string;
  bib_number?: string;
  division?: string;
  time_division?: '1D' | '2D' | '3D' | '4D' | '5D';
  run_time?: number;
  position?: number;
  run_order?: number;
  has_run: boolean;
  penalties: number;
  status: 'pending' | 'running' | 'complete' | 'scratched';
  created_at: string;
}

export interface OnboardingContent {
  id: string;
  title: string;
  subtitle?: string;
  content: string;
  content_type: 'tutorial' | 'safety' | 'basics' | 'mentor_matching' | 'equipment' | 'community';
  slide_order: number;
  image_url?: string;
  video_url?: string;
  icon_name?: string;
  target_audience: 'beginner' | 'youth' | 'all';
  is_required: boolean;
  estimated_read_time_seconds: number;
  is_active: boolean;
  created_at: string;
}

export interface UserOnboardingProgress {
  id: string;
  user_id: string;
  slide_id: string;
  completed: boolean;
  time_spent_seconds: number;
  completed_at?: string;
  created_at: string;
}

export interface TravelPlan {
  id: string;
  user_id: string;
  title: string;
  description?: string;
  start_location: string;
  start_lat?: number;
  start_lng?: number;
  end_location: string;
  end_lat?: number;
  end_lng?: number;
  departure_date?: string;
  estimated_arrival_date?: string;
  total_distance_miles?: number;
  estimated_fuel_cost_cents?: number;
  event_id?: string;
  event_name?: string;
  weather_data?: any;
  route_data?: any;
  vehicle_info?: any;
  travel_status: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  is_shared: boolean;
  created_at: string;
}

export interface TravelStop {
  id: string;
  travel_plan_id: string;
  stop_order: number;
  stop_type: 'gas' | 'food' | 'rest' | 'lodging' | 'event' | 'attraction' | 'other';
  name: string;
  address?: string;
  location_lat?: number;
  location_lng?: number;
  estimated_arrival?: string;
  estimated_duration_minutes: number;
  notes?: string;
  cost_estimate_cents?: number;
  is_completed: boolean;
  completed_at?: string;
  actual_cost_cents?: number;
  created_at: string;
}
