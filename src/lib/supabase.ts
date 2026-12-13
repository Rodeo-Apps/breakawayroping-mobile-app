// src/lib/supabase.ts
//
// One Supabase project backs the whole Rodeoapps.pro consumer platform
// (BarrelConnect, BreakawayRoping, …) so profiles, follows, messages and the
// suite-wide premium entitlement are shared across every rodeo app.

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { createClient } from '@supabase/supabase-js';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

/** Shared Rodeoapps.pro project. The URL is public; the anon key comes from env. */
export const SHARED_SUPABASE_URL = 'https://xvqdxghqmgvsygaulzub.supabase.co';

export const supabaseUrl = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  extra.supabaseUrl ||
  SHARED_SUPABASE_URL
).trim();

export const supabaseAnonKey = (
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  extra.supabaseAnonKey ||
  ''
).trim();

if (!supabaseAnonKey) {
  console.warn(
    '[supabase] EXPO_PUBLIC_SUPABASE_ANON_KEY is not set. Copy .env.example to .env and fill it in.',
  );
}

export function assertSupabaseConfigured(): void {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing Supabase URL or anon key. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env and rebuild.',
    );
  }
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey || 'anon', {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
