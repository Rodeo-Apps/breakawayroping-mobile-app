export type T_WORKOUT_LOG = {
  id: string;
  workout_date: string;
  workout_time: string | null;
  workout_for: string;
  workout_type: string;
  duration_minutes: number;
  intensity: string;
  calories_burned: number | null;
  horse_name: string | null;
  horse_id: string | null;
  notes: string | null;
  created_at: string;
};

export type T_WORKOUT_HORSE = {
  id: string;
  name: string;
};
