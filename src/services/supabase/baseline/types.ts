/**
 * Types for the standing walk-around baseline.
 * Mirrors supabase/migrations/110_horse_rider_baselines.sql.
 */

export type BaselineStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "superseded";

export type CaptureQuality = {
  full_body_visible?: boolean;
  hooves_visible?: boolean;
  head_visible?: boolean;
  usable_views?: number;
  lighting?: "good" | "adequate" | "poor";
  obstructions?: string[];
};

export type HorseMeasurements = {
  body_length_ratio?: number | null;
  topline_length_ratio?: number | null;
  chest_depth_ratio?: number | null;
  neck_length_ratio?: number | null;
  cannon_length_ratio?: number | null;
  hip_height_ratio?: number | null;
  shoulder_angle_deg?: number | null;
  hip_angle_deg?: number | null;
  back_profile?: "short" | "medium" | "long" | "unknown";
  confidence?: number;
};

export type RiderMeasurements = {
  torso_ratio?: number | null;
  femur_ratio?: number | null;
  tibia_ratio?: number | null;
  arm_ratio?: number | null;
  shoulder_width_ratio?: number | null;
  confidence?: number;
};

export type DyadMeasurements = {
  seat_position_ratio?: number | null;
  stirrup_length_ratio?: number | null;
  heel_hip_shoulder_alignment_deg?: number | null;
  rider_lateral_offset_ratio?: number | null;
  confidence?: number;
};

/** What is normal for this pair at rest — not a list of faults. */
export type RestingAsymmetry = {
  rider_shoulder_tilt_deg?: number | null;
  rider_hip_tilt_deg?: number | null;
  rider_head_offset_ratio?: number | null;
  horse_stance_even?: boolean;
  notes?: string;
  confidence?: number;
};

export type BaselineDerived = {
  horse_inches?: Record<string, number> | null;
  rider_height_inches?: number | null;
  scale_reference_inches?: number | null;
  scale_available?: boolean;
  /** Plain-language reason there are no inches, when there are none. */
  scale_unavailable_reason?: string | null;
};

export type BaselineMeasurements = {
  is_horse_and_rider?: boolean;
  capture_quality?: CaptureQuality;
  horse?: HorseMeasurements;
  rider?: RiderMeasurements;
  dyad?: DyadMeasurements;
  resting_asymmetry?: RestingAsymmetry;
  derived?: BaselineDerived;
  confidence?: number;
  notes?: string;
  analysis_version?: number;
  /** 2-4 plain-English sentences for the owner (new captures only). */
  plain_summary?: string;
  /** Not-a-veterinary-judgment notice stored with each new capture. */
  disclaimer?: string;
  [key: string]: unknown;
};

export type HorseRiderBaseline = {
  id: string;
  user_id: string;
  horse_id: string | null;
  horse_name: string | null;
  label: string | null;
  horse_height_hands: number | null;
  rider_height_inches: number | null;
  status: BaselineStatus;
  failure_reason: string | null;
  video_storage_path: string | null;
  frame_paths: string[];
  view_labels: string[];
  measurements: BaselineMeasurements;
  scale_reference_inches: number | null;
  quality_score: number | null;
  confidence: number | null;
  captured_at: string;
  recommended_recapture_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type CreateBaselineInput = {
  /** Local URI of the walk-around clip. */
  videoUri: string;
  videoDurationMs?: number | null;
  horseId?: string | null;
  horseName?: string | null;
  /** Height in hands, e.g. 15.2. The one real measurement we ask for. */
  horseHeightHands?: number | null;
  riderHeightInches?: number | null;
  label?: string | null;
};

export type BaselineProgress = {
  phase: "extracting" | "uploading" | "saving" | "analyzing";
  /** 0-1 within the current phase, when known. */
  ratio?: number;
};

/**
 * Real-world measurements produced for a run when it is scaled against a
 * baseline. Mirrors the `calibrated_measurements` JSONB column on
 * video_analyses (migration 111) and the block the analyze-video function
 * returns. Every distance is nullable — the analyzer returns null for any
 * barrel it could not see well enough to measure, rather than guessing.
 */
export type ScaleConfidence = "high" | "medium" | "low";

export type CalibratedMeasurements = {
  pocket_barrel_1_inches?: number | null;
  pocket_barrel_2_inches?: number | null;
  pocket_barrel_3_inches?: number | null;
  rate_point_barrel_1_feet?: number | null;
  rate_point_barrel_2_feet?: number | null;
  rate_point_barrel_3_feet?: number | null;
  /** The reference horse height the analyzer scaled against, echoed back. */
  scale_reference_horse_height_inches?: number | null;
  scale_confidence?: ScaleConfidence;
  [key: string]: unknown;
};

/** A baseline match for an unlabelled clip. */
export type BaselineMatch = {
  baseline_id: string;
  horse_id: string | null;
  horse_name: string | null;
  label: string | null;
  similarity: number | null;
};
