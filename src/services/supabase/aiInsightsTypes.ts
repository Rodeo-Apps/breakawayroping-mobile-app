export type T_AI_RUN_INSIGHT = {
  id: string;
  run_id: string;
  user_id: string;
  insight_text: string;
  insight_type: string;
  confidence_score?: number;
  analysis_data?: Record<string, unknown> | null;
  tokens_used?: number;
  model_version?: string;
  created_at: string;
  runs?: {
    time_seconds: number;
    run_date: string;
    horses?: Array<{ name: string }>;
  };
};

export type T_AI_INSIGHT_RUN = {
  id: string;
  time_seconds: number;
  run_date: string;
  status: string;
  horses?: Array<{ name: string }>;
};
