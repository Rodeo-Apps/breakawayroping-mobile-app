import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useReportReasonOptions } from '@/services/supabase/useReportReasonOptions';
import { showAlert } from '@/utils/toast';
import { colors, radius, spacing } from '@/constants/theme';

const KINDS = ['user', 'group', 'post', 'comment', 'message'] as const;
type Kind = (typeof KINDS)[number];

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

/**
 * Report a user, post, comment or message. Writes to the shared user_reports
 * table, with reasons from report_reason_options, exactly like BarrelConnect.
 */
export default function ReportContentScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ kind?: string; targetId?: string; reportedUserId?: string; title?: string }>();
  const kindRaw = first(params.kind);
  const kind = (KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as Kind) : null;
  const targetId = first(params.targetId);
  const reportedUserId = first(params.reportedUserId);

  const { dropdownOptions: reasons, loading, error } = useReportReasonOptions();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);

  if (!kind || !targetId) {
    return (
      <View style={st.center}>
        <Text style={st.muted}>Missing report details. Go back and try again.</Text>
      </View>
    );
  }

  const submit = async () => {
    if (!user || !reason) return;
    setSending(true);
    const { error: err } = await supabase.from('user_reports').insert({
      reporter_id: user.id,
      reported_user_id: kind === 'user' ? targetId : reportedUserId || null,
      reported_content_id: kind === 'user' ? null : targetId,
      reported_content_type: kind,
      reason,
      description: details.trim() || null,
    });
    setSending(false);
    if (err) {
      showAlert(err.message || 'Could not send your report.');
      return;
    }
    showAlert('Thanks. Your report was sent and our team will review it.');
    router.back();
  };

  return (
    <ScrollView style={st.container} contentContainerStyle={st.content}>
      <Text style={st.title}>{first(params.title) || 'Report'}</Text>
      <Text style={st.muted}>Why are you reporting this?</Text>
      {loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : error ? (
        <Text style={st.muted}>{error}</Text>
      ) : (
        reasons.map((r) => (
          <TouchableOpacity
            key={r.value}
            style={[st.option, reason === r.value && st.optionOn]}
            onPress={() => setReason(r.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: reason === r.value }}
          >
            <Text style={[st.optionText, reason === r.value && st.optionTextOn]}>{r.label}</Text>
          </TouchableOpacity>
        ))
      )}
      <TextInput
        style={st.input}
        value={details}
        onChangeText={setDetails}
        placeholder="Anything else we should know? (optional)"
        placeholderTextColor={colors.muted}
        multiline
      />
      <TouchableOpacity style={[st.send, (!reason || sending) && st.disabled]} disabled={!reason || sending} onPress={submit}>
        <Text style={st.sendText}>{sending ? 'Sending…' : 'Send report'}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: spacing.screenX },
  content: { padding: spacing.screenX, gap: 10, paddingBottom: 60 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  muted: { color: colors.muted, fontSize: 14 },
  option: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.control, padding: 14 },
  optionOn: { borderColor: colors.accent },
  optionText: { color: colors.text, fontSize: 15 },
  optionTextOn: { color: colors.accent, fontWeight: '700' },
  input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.control, padding: 12, minHeight: 80, color: colors.text, textAlignVertical: 'top' },
  send: { backgroundColor: colors.accent, borderRadius: radius.control, paddingVertical: 14, alignItems: 'center', marginTop: 6 },
  sendText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  disabled: { opacity: 0.5 },
});
