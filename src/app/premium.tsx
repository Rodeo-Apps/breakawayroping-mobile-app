import { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { router } from 'expo-router';
import type { Product, ProductSubscription } from 'react-native-iap';
import {
  fetchCreditPackProducts,
  fetchSubscriptionProducts,
  purchaseCreditPack,
  purchaseSubscription,
  restoreUserPurchases,
  subscribeToCreditsChanged,
  syncKnownPurchasesWithBackend,
} from '@/services/iapService';
import { useAuth } from '@/contexts/AuthContext';
import { colors, spacing, radius } from '@/constants/theme';

const PERKS = [
  'One Premium unlocks every Rodeoapps.pro app',
  '3 full AI run analyses a month, shared across the apps',
  'Seven-phase breakdown with coded faults and fixes',
  'Walk-around horse baseline and measured distances',
  'Add-on analysis packs when you need more',
];

const priceOf = (p: Product | ProductSubscription): string =>
  (p as { displayPrice?: string }).displayPrice ?? '';

export default function PremiumScreen() {
  const { user, profile, refreshProfile } = useAuth();
  const isPremium = profile?.has_premium_access === true;
  const [plans, setPlans] = useState<ProductSubscription[]>([]);
  const [packs, setPacks] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [subs, packList] = await Promise.all([
          fetchSubscriptionProducts().catch(() => [] as ProductSubscription[]),
          fetchCreditPackProducts().catch(() => [] as Product[]),
        ]);
        if (alive) {
          setPlans(subs);
          setPacks(packList);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    const unsub = subscribeToCreditsChanged(() => {
      Alert.alert('Analyses added', 'Your analysis pack is ready to use.');
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  // The purchase result arrives through IapPurchaseBridge (server-verified);
  // this screen only starts the store sheet.
  const buy = async (start: () => Promise<void>) => {
    setBusy(true);
    try {
      await start();
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Please try again';
      if (!/cancel/i.test(message)) Alert.alert('Purchase failed', message);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    setBusy(true);
    try {
      await restoreUserPurchases();
      await syncKnownPurchasesWithBackend();
      await refreshProfile();
      Alert.alert('Restored', 'Your purchases have been checked.');
    } catch (e: unknown) {
      Alert.alert('Restore failed', e instanceof Error ? e.message : 'Please try again');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={s.container} contentContainerStyle={s.content}>
      <Text style={s.icon}>⭐</Text>
      <Text style={s.title}>{isPremium ? "You're Premium" : 'Rodeo Apps Premium'}</Text>
      <Text style={s.body}>
        {isPremium
          ? 'Every Rodeoapps.pro app is unlocked. Need more analyses this month? Grab a pack.'
          : 'Free includes 1 AI Quick Check a month. Premium turns every run into coaching.'}
      </Text>

      {!isPremium && (
        <View style={s.perks}>
          {PERKS.map((perk) => (
            <View key={perk} style={s.perkRow}>
              <Text style={s.check}>✓</Text>
              <Text style={s.perkText}>{perk}</Text>
            </View>
          ))}
        </View>
      )}

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 24 }} />
      ) : isPremium ? (
        packs.length === 0 ? (
          <Text style={s.note}>Analysis packs are not available right now.</Text>
        ) : (
          packs.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={[s.planBtn, busy && s.disabled]}
              disabled={busy}
              onPress={() => buy(() => purchaseCreditPack(p.id, user?.id))}
            >
              <Text style={s.planTitle}>{p.title}</Text>
              <Text style={s.planPrice}>{priceOf(p)}</Text>
            </TouchableOpacity>
          ))
        )
      ) : plans.length === 0 ? (
        <Text style={s.note}>Subscription options are not available right now. Please try again later.</Text>
      ) : (
        plans.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[s.planBtn, busy && s.disabled]}
            disabled={busy}
            onPress={() => buy(() => purchaseSubscription(p.id, user?.id))}
          >
            <Text style={s.planTitle}>{p.title}</Text>
            <Text style={s.planPrice}>{priceOf(p)}</Text>
          </TouchableOpacity>
        ))
      )}

      <TouchableOpacity onPress={handleRestore} disabled={busy} style={{ marginTop: 8 }}>
        <Text style={s.link}>Restore purchases</Text>
      </TouchableOpacity>
      {isPremium && (
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 8 }}>
          <Text style={s.link}>Done</Text>
        </TouchableOpacity>
      )}
      <Text style={s.legal}>
        Payment is charged to your app store account. Subscriptions renew automatically unless cancelled at least 24 hours
        before the end of the period. Manage in your app store settings. Analysis packs are for Premium members and can be
        used only while Premium is active.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screenX, gap: 12, alignItems: 'center' },
  icon: { fontSize: 48 },
  title: { fontSize: 26, fontWeight: '700', color: colors.text, textAlign: 'center' },
  body: { fontSize: 15, color: colors.muted, textAlign: 'center', lineHeight: 22 },
  perks: { alignSelf: 'stretch', gap: 12, marginVertical: 16 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  check: { color: colors.success, fontSize: 18, fontWeight: '700' },
  perkText: { color: colors.text, fontSize: 15, flex: 1 },
  planBtn: {
    alignSelf: 'stretch',
    backgroundColor: colors.accent,
    borderRadius: radius.control,
    padding: 18,
    alignItems: 'center',
    gap: 4,
  },
  planTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  planPrice: { color: '#fff', fontSize: 14 },
  disabled: { opacity: 0.6 },
  note: { color: colors.muted, textAlign: 'center', marginTop: 16 },
  link: { color: colors.accent, fontSize: 14, textAlign: 'center' },
  legal: { color: colors.muted, fontSize: 11, textAlign: 'center', lineHeight: 16, marginTop: 16 },
});
