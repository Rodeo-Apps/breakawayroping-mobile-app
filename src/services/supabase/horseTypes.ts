/** Optional aggregate from DB / view on `horses` */
export type T_HORSE_PERFORMANCE = {
  total_runs: number;
  best_time?: number;
  average_time?: number;
};

/** Row from `horses` for “my horses” list */
export type T_MY_HORSE_ROW = {
  id: string;
  owner_id?: string | null;
  user_id?: string | null;
  name: string;
  breed?: string | null;
  age?: number | null;
  color?: string | null;
  gender?: string | null;
  registration_number?: string | null;
  sire_name?: string | null;
  dam_name?: string | null;
  notes?: string | null;
  is_active: boolean | null;
  primary_photo?: string | null;
  created_at: string;
  horse_performance?: T_HORSE_PERFORMANCE | null;
};
