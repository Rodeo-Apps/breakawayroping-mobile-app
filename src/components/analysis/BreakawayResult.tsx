import { View, Text, StyleSheet } from 'react-native';
import { colors, radius } from '@/constants/theme';
import { BREAKAWAY_PHASES, faultLabel } from '@/constants/breakawayAnalysis';

export type PhaseAssessment = {
  phase: string;
  rating: 'good' | 'needs_work' | 'major_issue' | 'not_visible';
  observation: string;
};
export type RunFault = {
  category: string;
  description: string;
  severity: 'low' | 'medium' | 'high';
  phase: string | null;
};
export type RunOutcome = {
  barrier_broken?: boolean | null;
  catch_result?: string | null;
  string_release?: string | null;
  swings_observed?: number | null;
  estimated_time_seconds?: number | null;
} | null;
export type BreakawayAnalysis = {
  is_breakaway_roping?: boolean;
  overall_score?: number;
  summary?: string;
  confidence?: string;
  run_outcome?: RunOutcome;
  phase_assessments?: PhaseAssessment[];
  faults?: RunFault[];
  strengths?: string[];
  improvements?: string[];
  limitations?: string;
};

const RATING: Record<PhaseAssessment['rating'], { label: string; color: string }> = {
  good: { label: 'Good', color: '#2e7d32' },
  needs_work: { label: 'Needs work', color: '#ed6c02' },
  major_issue: { label: 'Fix first', color: '#c62828' },
  not_visible: { label: 'Not visible', color: colors.muted },
};
const SEVERITY_COLOR: Record<RunFault['severity'], string> = {
  low: colors.muted,
  medium: '#ed6c02',
  high: '#c62828',
};

function catchText(v?: string | null): string | null {
  switch (v) {
    case 'legal_neck':
      return 'Legal catch';
    case 'miss':
      return 'Missed';
    case 'illegal':
      return 'Illegal catch';
    default:
      return null;
  }
}

function Pill({ text, color }: { text: string; color: string }) {
  return (
    <View style={[st.pill, { backgroundColor: color }]}>
      <Text style={st.pillText}>{text}</Text>
    </View>
  );
}

/** Stupid-simple result: score, the run outcome, 7 phases, then what to fix. */
export function BreakawayResult({ analysis, mode }: { analysis: BreakawayAnalysis; mode?: 'quick' | 'full' }) {
  if (analysis.is_breakaway_roping === false) {
    return (
      <View style={st.card}>
        <Text style={st.cardTitle}>That doesn&apos;t look like a breakaway run</Text>
        <Text style={st.body}>{analysis.summary}</Text>
        <Text style={st.muted}>No analysis was used. Try a clip that shows the box, the calf and your throw.</Text>
      </View>
    );
  }
  const o = analysis.run_outcome ?? null;
  const caught = catchText(o?.catch_result);
  const phases = new Map((analysis.phase_assessments ?? []).map((p) => [p.phase, p]));
  const faults = analysis.faults ?? [];

  return (
    <View style={st.wrap}>
      <View style={st.scoreCard}>
        <Text style={st.score}>{Math.round(analysis.overall_score ?? 0)}</Text>
        <Text style={st.muted}>{mode === 'quick' ? 'Quick Check score' : 'Run score'}</Text>
      </View>

      <View style={st.pillRow}>
        {caught && <Pill text={caught} color={o?.catch_result === 'legal_neck' ? '#2e7d32' : '#c62828'} />}
        {typeof o?.barrier_broken === 'boolean' && (
          <Pill text={o.barrier_broken ? 'Broke the barrier' : 'Clean barrier'} color={o.barrier_broken ? '#c62828' : '#2e7d32'} />
        )}
        {o?.string_release === 'clean' && <Pill text="String broke clean" color="#2e7d32" />}
        {typeof o?.estimated_time_seconds === 'number' && o.estimated_time_seconds > 0 && (
          <Pill text={`~${o.estimated_time_seconds.toFixed(1)}s`} color={colors.accent} />
        )}
      </View>

      {analysis.summary ? <Text style={st.body}>{analysis.summary}</Text> : null}

      {phases.size > 0 && (
        <View style={st.card}>
          <Text style={st.cardTitle}>Your run, step by step</Text>
          {BREAKAWAY_PHASES.map(({ key, label }) => {
            const p = phases.get(key);
            if (!p) return null;
            const r = RATING[p.rating] ?? RATING.not_visible;
            return (
              <View key={key} style={st.row}>
                <View style={st.rowHead}>
                  <Text style={st.rowLabel}>{label}</Text>
                  <Text style={[st.rowRating, { color: r.color }]}>{r.label}</Text>
                </View>
                {p.rating !== 'not_visible' && p.observation ? <Text style={st.muted}>{p.observation}</Text> : null}
              </View>
            );
          })}
        </View>
      )}

      {faults.length > 0 && (
        <View style={st.card}>
          <Text style={st.cardTitle}>What to fix</Text>
          {faults.map((f, i) => (
            <View key={`${f.category}-${i}`} style={st.row}>
              <View style={st.rowHead}>
                <Text style={st.rowLabel}>{faultLabel(f.category)}</Text>
                <Text style={[st.rowRating, { color: SEVERITY_COLOR[f.severity] ?? colors.muted }]}>{f.severity}</Text>
              </View>
              {f.description ? <Text style={st.muted}>{f.description}</Text> : null}
            </View>
          ))}
        </View>
      )}

      {(analysis.strengths?.length ?? 0) > 0 && (
        <View style={st.card}>
          <Text style={st.cardTitle}>What you did well</Text>
          {analysis.strengths!.map((s, i) => (
            <Text key={`s-${i}`} style={st.body}>• {s}</Text>
          ))}
        </View>
      )}

      {analysis.limitations ? <Text style={st.muted}>Note: {analysis.limitations}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { gap: 12, alignSelf: 'stretch' },
  scoreCard: { alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.control, padding: 16 },
  score: { fontSize: 44, fontWeight: '800', color: colors.text },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: radius.control, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  row: { gap: 4 },
  rowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowLabel: { fontSize: 15, fontWeight: '600', color: colors.text, flex: 1 },
  rowRating: { fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  body: { fontSize: 15, color: colors.text, lineHeight: 21 },
  muted: { fontSize: 13, color: colors.muted, lineHeight: 19 },
});

export default BreakawayResult;
