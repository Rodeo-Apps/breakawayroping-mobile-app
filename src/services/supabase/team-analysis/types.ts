/**
 * Type definitions for the Team AI Video Analysis feature.
 * Mirrors the schema in supabase/migrations/083_team_analysis_tables.sql.
 */

export type TeamType = "school" | "custom";
export type TeamMemberRole = "rider" | "assistant_coach";
export type BatchStatus = "uploading" | "processing" | "completed" | "failed";
export type VideoStatus = "pending" | "processing" | "completed" | "failed";
export type MistakeSeverity = "low" | "medium" | "high";
export type IssuePriority = "low" | "medium" | "high";

export type CoachingTeam = {
  id: string;
  name: string;
  description: string | null;
  team_type: TeamType;
  school_id: string | null;
  owner_id: string;
  created_at: string;
  updated_at: string;
  is_sponsored?: boolean;
  seat_limit?: number | null;
  expires_at?: string | null;
  sponsorship_status?: "active" | "expired" | "revoked" | null;
  join_code?: string | null;
};

export type CoachingTeamWithMeta = CoachingTeam & {
  member_count?: number;
  school_name?: string | null;
};

export type TeamMember = {
  id: string;
  team_id: string;
  user_id: string;
  role: TeamMemberRole;
  joined_at: string;
  status?: "pending" | "active" | "removed";
  consumes_seat?: boolean;
};

export type TeamMemberWithProfile = TeamMember & {
  profile?: {
    id: string;
    name: string | null;
    avatar_url?: string | null;
  } | null;
};

export type TeamVideoBatch = {
  id: string;
  team_id: string;
  uploaded_by: string;
  batch_name: string;
  upload_date: string;
  status: BatchStatus;
  total_videos: number;
  processed_videos: number;
  created_at: string;
  updated_at: string;
};

export type TeamVideo = {
  id: string;
  batch_id: string;
  team_id: string;
  rider_id: string | null;
  /** Legacy public URL. Unusable since the bucket went private (098). */
  video_url: string;
  /** Object path in the team-videos bucket; sign this to play the video. */
  storage_path?: string | null;
  horse_name: string | null;
  event_type: string | null;
  drill_name: string | null;
  upload_date: string;
  duration: number | null;
  /** video-frames object paths, saved so analysis can resume after the app closes. */
  frame_paths?: string[] | null;
  status: VideoStatus;
  created_at: string;
  updated_at: string;
};

export type AnalysisMistake = {
  /** A code from src/constants/faultTaxonomy.ts. Legacy rows hold free text. */
  category: string;
  description: string;
  severity: MistakeSeverity;
  /** Run phase (start, position, delivery, catch, stop, rider) or null when run-wide. */
  phase?: string | null;
  confidence?: number | null;
};

export type AnalysisTimestamp = {
  time: string;
  label: string;
  type: "good" | "mistake";
};

export type RunAnalysisData = {
  is_breakaway_roping?: boolean;
  confidence?: number;
  overall_score?: number;
  summary?: string;
  run_outcome?: {
    barrier_broken?: boolean | null;
    catch_result?: string;
    string_release?: string;
    estimated_time_seconds?: number | null;
  };
  mistakes?: AnalysisMistake[];
  strengths?: string[];
  timestamps?: AnalysisTimestamp[];
  [key: string]: unknown;
};

export type RunAnalysisResult = {
  id: string;
  video_id: string;
  analysis_data: RunAnalysisData;
  mistakes_identified: AnalysisMistake[];
  timestamps: AnalysisTimestamp[];
  confidence_score: number | null;
  analyzed_at: string;
};

export type TeamVideoWithResult = TeamVideo & {
  result?: RunAnalysisResult | null;
  rider_name?: string | null;
};

export type CommonMistake = {
  category: string;
  /** Human label for the code. Absent on reports generated before 099. */
  label?: string;
  description: string;
  affected_riders: number;
  frequency: number;
  /** Share of the squad showing this fault — the number coaches act on. */
  prevalence_pct?: number | null;
};

/** One fault, this batch against the team's previous completed batch. */
export type FaultTrendEntry = {
  category: string;
  label: string;
  affected_riders: number;
  previous_affected_riders: number | null;
  /** Negative means fewer riders than last time. */
  change: number | null;
};

export type SuggestedDrill = {
  name: string;
  targets: string;
  description: string;
};

export type TopIssue = {
  title: string;
  detail: string;
  priority: IssuePriority;
};

export type RiderBreakdownEntry = {
  rider_id: string | null;
  rider_name: string;
  videos: number;
  avg_score: number;
  mistakes: AnalysisMistake[];
};

export type RiderBreakdown = {
  team_avg_score: number;
  riders_in_batch?: number;
  riders: RiderBreakdownEntry[];
  summary?: string;
  trend?: FaultTrendEntry[];
  previous_batch_name?: string | null;
};

/** A row of get_team_fault_trend: one fault in one past batch. */
export type TeamFaultTrendRow = {
  batch_id: string;
  batch_name: string | null;
  batch_date: string;
  fault_code: string;
  label: string | null;
  phase: string | null;
  affected_riders: number;
  occurrence_count: number;
  riders_in_batch: number;
  prevalence_pct: number | null;
};

export type TeamAnalysisReport = {
  id: string;
  batch_id: string;
  team_id: string;
  taxonomy_version?: number | null;
  common_mistakes: CommonMistake[];
  rider_breakdown: RiderBreakdown;
  suggested_drills: SuggestedDrill[];
  top_issues: TopIssue[];
  generated_at: string;
};

// ---- Input payloads ----

export type CreateTeamInput = {
  name: string;
  description?: string | null;
  team_type: TeamType;
  school_id?: string | null;
};

export type AddTeamMemberInput = {
  team_id: string;
  user_id: string;
  role?: TeamMemberRole;
};

export type VideoTagInput = {
  /** Local video URI selected on device. */
  uri: string;
  rider_id?: string | null;
  horse_name?: string | null;
  event_type?: string | null;
  drill_name?: string | null;
  duration?: number | null;
};

// ---- Team codes ----

/** A code a coach hands out. Riders redeem it for premium + a roster spot. */
export type TeamCode = {
  id: string;
  code: string;
  label: string | null;
  duration_months: number | null;
  max_redemptions: number | null;
  redemption_count: number;
  code_expires_at: string | null;
  is_active: boolean;
  season_year: number | null;
  created_at: string;
};

export type CreateTeamCodeInput = {
  teamId: string;
  /** Months of premium each rider gets. 1-24. */
  durationMonths?: number;
  /** Seats. Null for unlimited, but prefer a real number. */
  maxRedemptions?: number | null;
  /** When the CODE stops working — end of season, not end of access. */
  codeExpiresAt?: string | null;
  label?: string | null;
};

/** What redeem_promo_code returns now that codes can carry a team. */
export type RedeemCodeResult = {
  success: boolean;
  message: string;
  expiresAt: string | null;
  isLifetime: boolean;
  kind: "single" | "master" | "team" | null;
  teamId: string | null;
  teamName: string | null;
  schoolId: string | null;
  grantedCoachRole: boolean;
};

// ---- Coach access ----

export type CoachAccess = {
  /** Premium by any route: purchase, promo, sponsored team, lifetime. */
  isPremium: boolean;
  /** Verified school staff, approved private trainer, or sponsor-code coach. */
  isVerifiedCoach: boolean;
  /** Coach tier from the entitlement resolver. */
  canUseCoachTools: boolean;
  /** A private-coach application is in the queue. */
  pendingCredential: boolean;
};
