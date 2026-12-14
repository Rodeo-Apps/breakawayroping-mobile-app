import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import type { Profile as BaseProfile } from '@/types';
import {
  NONE_ENTITLEMENT,
  parseEntitlement,
  setCachedEntitlement,
  type Entitlement,
} from '@/utils/premiumEntitlement';

/**
 * Shared Rodeoapps.pro profile (public.profiles, BarrelConnect schema) plus the
 * fields this app derives from it. One account works in every Rodeo Apps app.
 */
export type Profile = BaseProfile & {
  /** Alias of `name` (kept for older screens). */
  full_name: string | null;
  /** True when the suite entitlement resolver (or the profile flags) say Premium/Coach. */
  has_premium_access: boolean;
  /** Verified coach (school_staff.is_verified / is_verified_coach). */
  is_coach: boolean;
  /** Verified school this coach belongs to, if any. */
  school_id: string | null;
};

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  entitlement: Entitlement;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function isFuture(value: string | null | undefined): boolean {
  if (!value) return false;
  const t = new Date(value).getTime();
  return !Number.isNaN(t) && t > Date.now();
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement>(NONE_ENTITLEMENT);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async (userId: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (!data) return;
    const row = data as Record<string, unknown>;

    // Suite-wide entitlement (migration 2001 wraps BarrelConnect's resolve_entitlement).
    let resolved: Entitlement = NONE_ENTITLEMENT;
    let resolvedOk = false;
    for (const fn of ['resolve_suite_entitlement', 'resolve_entitlement']) {
      const { data: ent, error } = await supabase.rpc(fn, { p_user_id: userId });
      if (!error && ent) {
        resolved = parseEntitlement(ent);
        resolvedOk = true;
        break;
      }
    }
    setEntitlement(resolved);
    setCachedEntitlement(resolved);

    // Fallback to the profile flags only when the resolver is not reachable.
    const flagPremium =
      row.has_lifetime_access === true ||
      (row.is_premium === true && (!row.premium_expires_at || isFuture(row.premium_expires_at as string)));
    const hasPremium = resolvedOk ? resolved.tier !== 'none' : flagPremium;

    // Verified coach + school via the shared school_staff table.
    let isCoach = resolved.tier === 'coach';
    let schoolId: string | null = null;
    const { data: staff } = await supabase
      .from('school_staff')
      .select('school_id, is_verified')
      .eq('user_id', userId)
      .eq('is_verified', true)
      .limit(1);
    if (staff && staff[0]) {
      isCoach = true;
      schoolId = (staff[0].school_id as string) ?? null;
    }

    const name = (row.name as string | null) ?? null;
    setProfile({
      ...(row as unknown as BaseProfile),
      name: name ?? undefined,
      full_name: name,
      has_premium_access: hasPremium,
      is_coach: isCoach,
      school_id: schoolId,
    });
    // Store purchases are verified on the server (iap-verify-client-purchase)
    // and reconciled on every launch by IapPurchaseBridge, which then calls
    // refreshProfile. The profile row is the source of truth here.
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id).finally(() => setLoading(false));
      else setLoading(false);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id);
      else {
        setProfile(null);
        setEntitlement(NONE_ENTITLEMENT);
        setCachedEntitlement(null);
      }
    });
    return () => subscription.unsubscribe();
  }, [fetchProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, fullName: string) => {
    // The shared profile trigger reads `name` (BarrelConnect); `full_name` is kept for older triggers.
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name: fullName, full_name: fullName } },
    });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setEntitlement(NONE_ENTITLEMENT);
    setCachedEntitlement(null);
    router.replace('/auth/login');
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user) await fetchProfile(user.id);
  }, [user, fetchProfile]);

  const value = useMemo(
    () => ({ session, user, profile, entitlement, loading, signIn, signUp, signOut, refreshProfile }),
    [session, user, profile, entitlement, loading, signIn, signUp, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
