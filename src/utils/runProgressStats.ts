export type T_PROGRESS_RUN = {
  id: string;
  time_seconds: number;
  time_division?: string | null;
  status: string;
  created_at: string;
  horse_id?: string | null;
};

export type T_RUNS_STATS = {
  totalRuns: number;
  bestTime: number | null;
  averageTime: number | null;
  completeRuns: number;
  divisionBreakdown: Record<string, number>;
};

export const computeRunStats = (runsData: T_PROGRESS_RUN[]): T_RUNS_STATS => {
  if (runsData.length === 0) {
    return {
      totalRuns: 0,
      bestTime: null,
      averageTime: null,
      completeRuns: 0,
      divisionBreakdown: {},
    };
  }

  const completeRuns = runsData.filter((r) => r.status === "complete");
  const times = completeRuns.map((r) => r.time_seconds);
  const bestTime = times.length > 0 ? Math.min(...times) : null;
  const averageTime =
    times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : null;

  const divisionBreakdown: Record<string, number> = {};
  completeRuns.forEach((run) => {
    if (run.time_division) {
      divisionBreakdown[run.time_division] =
        (divisionBreakdown[run.time_division] || 0) + 1;
    }
  });

  return {
    totalRuns: runsData.length,
    bestTime,
    averageTime,
    completeRuns: completeRuns.length,
    divisionBreakdown,
  };
};

/** "Improvement" %: how much slower avg is vs best (0–100). Used like ProgressScreen. */
export const getConsistencyImprovementPercent = (stats: T_RUNS_STATS): number => {
  if (stats.bestTime == null || stats.averageTime == null) return 0;
  const improvement =
    ((stats.averageTime - stats.bestTime) / stats.averageTime) * 100;
  return Math.min(Math.max(improvement, 0), 100);
};

export const getDivisionColor = (division: string): string => {
  switch (division) {
    case "1D":
      return "#ef4444";
    case "2D":
      return "#f59e0b";
    case "3D":
      return "#eab308";
    case "4D":
      return "#22c55e";
    case "5D":
      return "#3b82f6";
    default:
      return "#6b7280";
  }
};

export const formatRunTime = (seconds: number) => seconds.toFixed(2);
