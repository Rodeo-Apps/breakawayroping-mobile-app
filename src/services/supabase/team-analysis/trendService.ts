import { supabase } from "@/lib/supabase";
import type { TeamFaultTrendRow } from "./types";

/**
 * Fault prevalence across a team's recent completed batches.
 *
 * This is the question behind the whole feature: not "what is wrong with this
 * rider" but "is what I worked on last month actually fixed".
 */
export async function getTeamFaultTrend(
  teamId: string,
  batchLimit = 6,
): Promise<TeamFaultTrendRow[]> {
  const { data, error } = await supabase.rpc("get_team_fault_trend", {
    p_team_id: teamId,
    p_batch_limit: batchLimit,
  });
  if (error) throw error;
  return (data ?? []) as TeamFaultTrendRow[];
}

export type FaultTrendSeries = {
  faultCode: string;
  label: string;
  /** Oldest first, so a chart reads left to right. */
  points: Array<{
    batchId: string;
    batchName: string | null;
    batchDate: string;
    affectedRiders: number;
    ridersInBatch: number;
    prevalencePct: number | null;
  }>;
  /** Change in affected riders from the first batch to the most recent. */
  netChange: number | null;
};

/** Group flat trend rows into one series per fault, most prevalent first. */
export function toFaultTrendSeries(rows: TeamFaultTrendRow[]): FaultTrendSeries[] {
  const byFault = new Map<string, FaultTrendSeries>();

  // Rows arrive newest first; build oldest-first series for charting.
  for (const row of [...rows].reverse()) {
    const existing = byFault.get(row.fault_code) ?? {
      faultCode: row.fault_code,
      label: row.label ?? row.fault_code,
      points: [],
      netChange: null,
    };
    existing.points.push({
      batchId: row.batch_id,
      batchName: row.batch_name,
      batchDate: row.batch_date,
      affectedRiders: Number(row.affected_riders) || 0,
      ridersInBatch: Number(row.riders_in_batch) || 0,
      prevalencePct: row.prevalence_pct,
    });
    byFault.set(row.fault_code, existing);
  }

  const series = Array.from(byFault.values());
  for (const s of series) {
    if (s.points.length >= 2) {
      s.netChange =
        s.points[s.points.length - 1].affectedRiders - s.points[0].affectedRiders;
    }
  }

  return series.sort((a, b) => {
    const aLatest = a.points[a.points.length - 1]?.affectedRiders ?? 0;
    const bLatest = b.points[b.points.length - 1]?.affectedRiders ?? 0;
    return bLatest - aLatest;
  });
}
