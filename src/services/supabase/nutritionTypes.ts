export type T_NUTRITION_LOG = {
  id: string;
  log_date: string;
  meal_type: string;
  food_name?: string;
  item_name?: string;
  calories: number;
  protein_grams: number;
  carbs_grams: number;
  fat_grams: number;
};
