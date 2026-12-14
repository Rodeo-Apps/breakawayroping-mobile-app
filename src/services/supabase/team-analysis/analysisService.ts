import { supabase } from "@/lib/supabase";
import type {
  RunAnalysisResult,
  TeamAnalysisReport,
  TeamVideoWithResult,
} from "./types";

const RESULT_COLUMNS =
  "id, video_id, analysis_data, mistakes_identified, timestamps, confidence_score, analyzed_at";
const REPORT_COLUMNS =
  "id, batch_id, team_id, common_mistakes, rider_breakdown, suggested_drills, top_issues, generated_at";
const VIDEO_WITH_RIDER =
  "id, batch_id, team_id, rider_id, video_url, storage_path, horse_name, event_type, drill_name, upload_date, duration, status, frame_paths, created_at, updated_at, profiles(name)";

/** Fetch the per-video analysis result for a single video. */
export async function getVideoResult(
  videoId: string,
): Promise<RunAnalysisResult | null> {
  const { data, error } = await supabase
    .from("run_analysis_results")
    .select(RESULT_COLUMNS)
    .eq("video_id", videoId)
    .maybeSingle();
  if (error) throw error;
  return (data as RunAnalysisResult | null) || null;
}

/**
 * Fetch every video in a batch joined with its analysis result and rider name.
 * Used by the processing + report screens.
 */
export async function getBatchVideosWithResults(
  batchId: string,
): Promise<TeamVideoWithResult[]> {
  const { data: videos, error: videosError } = await supabase
    .from("team_videos")
    .select(VIDEO_WITH_RIDER)
    .eq("batch_id", batchId)
    .order("created_at", { ascending: true });
  if (videosError) throw videosError;
  return attachResults((videos || []) as any[]);
}

async function attachResults(list: any[]): Promise<TeamVideoWithResult[]> {
  const videoIds = list.map((v) => v.id);
  const resultByVideo = new Map<string, RunAnalysisResult>();
  if (videoIds.length > 0) {
    const { data: results, error: resultsError } = await supabase
      .from("run_analysis_results")
      .select(RESULT_COLUMNS)
      .in("video_id", videoIds);
    if (resultsError) throw resultsError;
    for (const r of (results || []) as RunAnalysisResult[]) {
      resultByVideo.set(r.video_id, r);
    }
  }

  return list.map((v) => ({
    id: v.id,
    batch_id: v.batch_id,
    team_id: v.team_id,
    rider_id: v.rider_id,
    video_url: v.video_url,
    storage_path: v.storage_path ?? null,
    horse_name: v.horse_name,
    event_type: v.event_type,
    drill_name: v.drill_name,
    upload_date: v.upload_date,
    duration: v.duration,
    status: v.status,
    frame_paths: v.frame_paths ?? null,
    created_at: v.created_at,
    updated_at: v.updated_at,
    rider_name: v.profiles?.name ?? null,
    result: resultByVideo.get(v.id) ?? null,
  }));
}

/** One team run, with its analysis, for the run screen. */
export async function getTeamVideoWithResult(
  videoId: string,
): Promise<TeamVideoWithResult | null> {
  const { data, error } = await supabase
    .from("team_videos")
    .select(VIDEO_WITH_RIDER)
    .eq("id", videoId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [row] = await attachResults([data]);
  return row ?? null;
}

/** Recent completed runs on a team, for rider and run comparisons. */
export async function listTeamVideosWithResults(
  teamId: string,
): Promise<TeamVideoWithResult[]> {
  const { data, error } = await supabase
    .from("team_videos")
    .select(VIDEO_WITH_RIDER)
    .eq("team_id", teamId)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) throw error;
  return attachResults((data || []) as any[]);
}

/** Fetch the aggregated team report for a batch (if generated). */
export async function getTeamReport(
  batchId: string,
): Promise<TeamAnalysisReport | null> {
  const { data, error } = await supabase
    .from("team_analysis_reports")
    .select(REPORT_COLUMNS)
    .eq("batch_id", batchId)
    .maybeSingle();
  if (error) throw error;
  return (data as TeamAnalysisReport | null) || null;
}

/** List all generated reports for a team (history). */
export async function listTeamReports(
  teamId: string,
): Promise<TeamAnalysisReport[]> {
  const { data, error } = await supabase
    .from("team_analysis_reports")
    .select(REPORT_COLUMNS)
    .eq("team_id", teamId)
    .order("generated_at", { ascending: false });
  if (error) throw error;
  return (data || []) as TeamAnalysisReport[];
}

/**
 * Call the generate-team-report edge function to aggregate the batch's
 * per-video analyses into a team report. Returns the stored report.
 */
export async function generateTeamReport(
  batchId: string,
): Promise<TeamAnalysisReport> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Not authenticated");

  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const response = await fetch(`${supabaseUrl}/functions/v1/breakaway-generate-team-report`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ batch_id: batchId }),
  });

  if (!response.ok) {
    let message = "Unknown error";
    try {
      const data = await response.json();
      message = data?.error || data?.message || JSON.stringify(data);
    } catch {
      try {
        message = await response.text();
      } catch {
        // ignore
      }
    }
    throw new Error(`Report generation failed (${response.status}): ${message}`);
  }

  // Re-fetch the canonical stored report so the client uses DB-typed shape.
  const stored = await getTeamReport(batchId);
  if (!stored) throw new Error("Report generated but could not be loaded");
  return stored;
}
