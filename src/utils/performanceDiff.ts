export type PerformanceDiff = {
  score_1: number | null;
  score_2: number | null;
  score_delta: number | null;
  shared_faults: string[];
  faults_only_in_1: string[];
  faults_only_in_2: string[];
};

function unique(codes: string[]) {
  return [...new Set(codes.filter((code) => code.trim().length > 0))];
}

/** Score and fault difference between two runs or two riders. */
export function buildPerformanceDiff(input: {
  score1: number | null;
  score2: number | null;
  faults1: string[];
  faults2: string[];
}): PerformanceDiff {
  const faults1 = unique(input.faults1);
  const faults2 = unique(input.faults2);
  const set2 = new Set(faults2);
  const set1 = new Set(faults1);
  const score1 = input.score1;
  const score2 = input.score2;
  return {
    score_1: score1,
    score_2: score2,
    score_delta:
      score1 !== null && score2 !== null ? score2 - score1 : null,
    shared_faults: faults1.filter((code) => set2.has(code)),
    faults_only_in_1: faults1.filter((code) => !set2.has(code)),
    faults_only_in_2: faults2.filter((code) => !set1.has(code)),
  };
}
