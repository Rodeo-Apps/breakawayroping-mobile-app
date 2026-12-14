import { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/contexts/AuthContext';
import { router } from 'expo-router';
import { uploadVideoAndCreateAnalysis, runVideoAnalysis, NoAnalysisCreditsError } from '@/utils/videoUpload';
import {
  getMyAnalysisCredits,
  describeAnalysisCredits,
  formatCreditsResetDate,
  type AnalysisCreditSummary,
} from '@/services/analysisCredits';
import { BreakawayResult, type BreakawayAnalysis } from '@/components/analysis/BreakawayResult';
import { colors, spacing, radius } from '@/constants/theme';

function AnalyzeInner() {
  const { user, profile } = useAuth();
  const isCoach = !!profile?.is_coach;

  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');

  const [individual, setIndividual] = useState<BreakawayAnalysis | null>(null);
  const [resultMode, setResultMode] = useState<'quick' | 'full'>('full');
  const [credits, setCredits] = useState<AnalysisCreditSummary | null>(null);
  const loadCredits = () => {
    getMyAnalysisCredits().then(setCredits);
  };
  useEffect(loadCredits, [user?.id]);
  // ---- Individual mode: 1 video -> personal critique --------------------
  async function runIndividual() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Please allow access to your videos.');
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      quality: 1,
    });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset || !user) return;

    setIndividual(null);
    setBusy(true);
    try {
      setStatusText('Uploading your run…');
      const { videoUrl, analysisId } = await uploadVideoAndCreateAnalysis({ asset, userId: user.id });
      setStatusText('Analyzing run…');
      const result = await runVideoAnalysis({
        videoUrl,
        videoId: analysisId,
        userId: user.id,
        videoUriForFrames: asset.uri,
        videoDurationMs: asset.duration ?? undefined,
      });
      setResultMode(result?.analysis_mode === 'quick' ? 'quick' : 'full');
      setIndividual((result?.analysis ?? null) as BreakawayAnalysis | null);
      loadCredits();
    } catch (e: any) {
      if (e instanceof NoAnalysisCreditsError) {
        Alert.alert('No analyses left', e.message, [
          { text: 'Not now', style: 'cancel' },
          { text: 'See Premium', onPress: () => router.push('/premium') },
        ]);
      } else {
        Alert.alert('Analysis failed', e?.message ?? 'Please try again');
      }
    } finally {
      setBusy(false);
      setStatusText('');
    }
  }

  return (
    <ScrollView style={st.container} contentContainerStyle={st.content}>
      <Text style={st.title}>AI Video Analysis</Text>
      <Text style={st.sub}>
        Film from the stands and get a breakaway-roping breakdown judged on barrier work,
        horse rate, loop delivery, catch, rope handling, string release, and timing.
      </Text>

      {credits && (
        <TouchableOpacity style={st.creditBox} onPress={() => router.push('/premium')}>
          <Text style={st.creditText}>{describeAnalysisCredits(credits)}</Text>
          <Text style={st.creditSub}>
            {credits.tier === 'none'
              ? 'Free: 1 Quick Check a month. Tap for Premium.'
              : formatCreditsResetDate(credits)
                ? `Resets ${formatCreditsResetDate(credits)}`
                : 'Shared across your Rodeoapps.pro apps'}
          </Text>
        </TouchableOpacity>
      )}

      {credits && credits.tier !== 'none' && (
        <TouchableOpacity style={st.linkRow} onPress={() => router.push('/baseline')}>
          <Text style={st.linkText}>Walk-around horse baseline (Premium) ›</Text>
        </TouchableOpacity>
      )}

      {isCoach && (
        <TouchableOpacity style={st.linkRow} onPress={() => router.push('/team-analysis')}>
          <Text style={st.linkText}>Coaching a team? Analyze a whole squad (coach tools) ›</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[st.btn, busy && st.disabled]}
        onPress={runIndividual}
        disabled={busy}
      >
        {busy ? (
          <View style={st.busyRow}>
            <ActivityIndicator color="#fff" />
            <Text style={st.btnText}>{statusText || 'Working…'}</Text>
          </View>
        ) : (
          <Text style={st.btnText}>Choose a video</Text>
        )}
      </TouchableOpacity>

      {individual && <BreakawayResult analysis={individual} mode={resultMode} />}
    </ScrollView>
  );
}

// No client-side gate: free riders get a monthly Quick Check, and the server
// (analyze-video) decides what each account may run.
export function AnalyzeScreen() {
  return <AnalyzeInner />;
}

export default AnalyzeScreen;

const st = StyleSheet.create({
  creditBox: { alignSelf: 'stretch', backgroundColor: colors.card, borderRadius: radius.control, padding: 12, borderWidth: 1, borderColor: colors.border },
  creditText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  creditSub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  linkRow: { alignSelf: 'stretch', paddingVertical: 4 },
  linkText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screenX, gap: 16 },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  sub: { fontSize: 15, color: colors.muted, lineHeight: 22 },
  toggle: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: radius.control, padding: 4, borderWidth: 1, borderColor: colors.border },
  toggleBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: radius.control - 2 },
  toggleBtnActive: { backgroundColor: colors.accent },
  toggleText: { color: colors.muted, fontWeight: '600' },
  toggleTextActive: { color: '#fff' },
  btn: { backgroundColor: colors.accent, borderRadius: radius.control, padding: 16, alignItems: 'center' },
  disabled: { opacity: 0.6 },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  result: { gap: 16, marginTop: 8 },
  scoreCard: { backgroundColor: colors.card, borderRadius: radius.card, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  scoreValue: { fontSize: 48, fontWeight: '800', color: colors.accent },
  scoreLabel: { fontSize: 14, color: colors.muted },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  badgeText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  summary: { fontSize: 15, color: colors.text, lineHeight: 22 },
  block: { backgroundColor: colors.card, borderRadius: radius.card, padding: spacing.cardPad, gap: 8, borderWidth: 1, borderColor: colors.border },
  blockTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  item: { fontSize: 14, color: colors.muted, lineHeight: 21 },
  critRow: { gap: 4, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  critHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  critLabel: { fontSize: 14, fontWeight: '600', color: colors.text, flex: 1 },
  critRating: { fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
});
