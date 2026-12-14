import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Session, User } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import {
  ensureAnalyticsCollectionEnabled,
  logAnalyticsEvent,
  setAnalyticsUserId,
} from "@/analytics";
import { AnalyticsEvents } from "@/analytics/events";
import { supabase } from "@/lib/supabase";
import {
  extractPasswordRecoveryParams,
  hasPasswordRecoveryCredentials,
  isPasswordRecoveryUrl,
  type PasswordRecoveryLinkStatus,
} from "@/utils/passwordRecoveryLink";
import { Profile } from "@/types";
import { requestAccountDeletion } from "@/services/supabase/deleteAccount";
import {
  registerForPushNotificationsAsync,
  savePushToken,
} from "@/utils/pushNotifications";
import {
  NONE_ENTITLEMENT,
  parseEntitlement,
  setCachedEntitlement,
  type Entitlement,
} from "@/utils/premiumEntitlement";
import {
  isNfrCampaignUrl,
  NFR_PENDING_STORAGE_KEY,
} from "@/constants/nfrCampaign";
import { useLoadEffect } from '@/hooks/useLoadEffect';

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  entitlement: Entitlement;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    roleIds: string[],
    schoolCode?: string,
  ) => Promise<{ sessionCreated: boolean }>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  verifyPasswordResetOtp: (email: string, otp: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  isPasswordRecovery: boolean;
  passwordRecoveryLinkStatus: PasswordRecoveryLinkStatus;
  clearPasswordRecovery: () => void;
  isNewSignup: boolean;
  clearNewSignup: () => void;
  pendingNfr: boolean;
  markNfrPending: () => void;
  clearNfrPending: () => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [entitlement, setEntitlement] = useState<Entitlement>(NONE_ENTITLEMENT);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [passwordRecoveryLinkStatus, setPasswordRecoveryLinkStatus] =
    useState<PasswordRecoveryLinkStatus>("idle");
  const [isNewSignup, setIsNewSignup] = useState(false);
  const [pendingNfr, setPendingNfr] = useState(false);

  const fetchProfile = useCallback(async (userId: string) => {
    try {
      try {
        await supabase.rpc("cleanup_expired_promo_access", {
          p_user_id: userId,
        });
      } catch {
        // Ignore when migration is not applied yet.
      }

      try {
        await supabase.rpc("reconcile_my_sponsored_seats");
      } catch {
        // Ignore when migration 121 is not applied yet.
      }

      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();

      if (error) throw error;
      setProfile(data ?? null);

      try {
        const { data: entitlementRow } = await supabase.rpc("resolve_entitlement", {
          p_user_id: userId,
        });
        const resolved = parseEntitlement(entitlementRow);
        setEntitlement(resolved);
        setCachedEntitlement(resolved);
      } catch {
        setEntitlement(NONE_ENTITLEMENT);
        setCachedEntitlement(null);
      }

      try {
        const pushToken = await registerForPushNotificationsAsync();
        if (pushToken) {
          await savePushToken(userId, pushToken);
        }
      } catch (pushError) {
        console.error("Error registering push notifications:", pushError);
      }
    } catch (error) {
      console.error("Error fetching profile:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  const establishRecoverySession = useCallback(async (url: string) => {
    const params = extractPasswordRecoveryParams(url);

    if (!hasPasswordRecoveryCredentials(params)) {
      return false;
    }

    if (params.code) {
      const { error } = await supabase.auth.exchangeCodeForSession(params.code);
      if (error) throw error;
    } else if (params.tokenHash) {
      const { error } = await supabase.auth.verifyOtp({
        type: "recovery",
        token_hash: params.tokenHash,
      });
      if (error) throw error;
    } else if (params.accessToken && params.refreshToken) {
      const { error } = await supabase.auth.setSession({
        access_token: params.accessToken,
        refresh_token: params.refreshToken,
      });
      if (error) throw error;
    }

    return true;
  }, []);

  const completePasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(true);
    setPasswordRecoveryLinkStatus("success");
    router.replace("/(auth)/reset-password");
  }, []);

  const processPasswordRecoveryUrl = useCallback(
    async (url: string) => {
      if (!isPasswordRecoveryUrl(url)) return;

      const params = extractPasswordRecoveryParams(url);
      const hasCredentials = hasPasswordRecoveryCredentials(params);
      const isResetRoute = url.toLowerCase().includes("reset-password");

      setPasswordRecoveryLinkStatus("processing");
      if (hasCredentials || isResetRoute) {
        setIsPasswordRecovery(true);
      }

      try {
        const established = hasCredentials
          ? await establishRecoverySession(url)
          : false;

        if (established) {
          void logAnalyticsEvent(
            AnalyticsEvents.passwordRecoveryDeepLinkSuccess,
          );
          completePasswordRecovery();
          return;
        }

        const { data } = await supabase.auth.getSession();
        if (data.session) {
          completePasswordRecovery();
          return;
        }

        if (hasCredentials || isResetRoute) {
          return;
        }

        setPasswordRecoveryLinkStatus("idle");
        setIsPasswordRecovery(false);
      } catch (error) {
        console.error("Failed to handle password recovery deep link:", error);
        setPasswordRecoveryLinkStatus("error");
        setIsPasswordRecovery(false);
      }
    },
    [completePasswordRecovery, establishRecoverySession],
  );

  const markNfrPending = useCallback(() => {
    setPendingNfr(true);
    void AsyncStorage.setItem(NFR_PENDING_STORAGE_KEY, "true");
  }, []);

  const clearNfrPending = useCallback(() => {
    setPendingNfr(false);
    void AsyncStorage.removeItem(NFR_PENDING_STORAGE_KEY);
  }, []);

  const processNfrCampaignUrl = useCallback(
    (url: string) => {
      if (!isNfrCampaignUrl(url)) {
        return;
      }
      setPendingNfr(true);
      void AsyncStorage.setItem(NFR_PENDING_STORAGE_KEY, "true");
      router.replace("/nfr");
    },
    [],
  );

  const incomingUrl = Linking.useURL();

  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
        setPasswordRecoveryLinkStatus("success");
        router.replace("/(auth)/reset-password");
      }

      if (nextSession?.user) {
        void fetchProfile(nextSession.user.id);
      } else {
        setProfile(null);
        setLoading(false);
        if (event === "SIGNED_OUT") {
          setIsPasswordRecovery(false);
          setPasswordRecoveryLinkStatus("idle");
        }
      }
    });

    void (async () => {
      const [initialUrl, pendingPaywall, pendingNfrFlag, { data }] =
        await Promise.all([
          Linking.getInitialURL(),
          AsyncStorage.getItem("new_signup_pending_paywall"),
          AsyncStorage.getItem(NFR_PENDING_STORAGE_KEY),
          supabase.auth.getSession(),
        ]);
      if (!mounted) return;

      if (pendingPaywall === "true") setIsNewSignup(true);
      if (pendingNfrFlag === "true") setPendingNfr(true);

      setSession(data.session);
      setUser(data.session?.user ?? null);

      if (data.session?.user) {
        await fetchProfile(data.session.user.id);
      } else {
        setLoading(false);
      }

      if (initialUrl) {
        await processPasswordRecoveryUrl(initialUrl);
        if (!isPasswordRecoveryUrl(initialUrl)) {
          processNfrCampaignUrl(initialUrl);
        }
      }
    })();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile, processNfrCampaignUrl, processPasswordRecoveryUrl]);

  const handleIncomingUrl = useCallback(async () => {
    if (!incomingUrl) return;
    void processPasswordRecoveryUrl(incomingUrl);
    if (!isPasswordRecoveryUrl(incomingUrl)) {
      processNfrCampaignUrl(incomingUrl);
    }
  }, [incomingUrl, processNfrCampaignUrl, processPasswordRecoveryUrl]);
  useLoadEffect(handleIncomingUrl);

  useEffect(() => {
    if (passwordRecoveryLinkStatus !== "processing" || session) return;

    const timer = setTimeout(() => {
      setPasswordRecoveryLinkStatus("error");
      setIsPasswordRecovery(false);
    }, 8000);

    return () => clearTimeout(timer);
  }, [passwordRecoveryLinkStatus, session]);

  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`profile_updates_${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${user.id}`,
        },
        (payload: any) => {
          const nextProfile = payload.new ?? null;
          setProfile(nextProfile ?? null);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "team_members",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          void fetchProfile(user.id);
        },
      )
      .subscribe();

    return () => {
      channel.unsubscribe();
    };
  }, [fetchProfile, user?.id]);

  const userId = user?.id;
  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    await fetchProfile(userId);
  }, [fetchProfile, userId]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
  }, []);

  const clearNewSignup = useCallback(() => {
    setIsNewSignup(false);
    void AsyncStorage.removeItem("new_signup_pending_paywall");
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      fullName: string,
      roleIds: string[],
      schoolCode?: string,
    ): Promise<{ sessionCreated: boolean }> => {
      // Set the flag before auth so it's ready when SIGNED_IN fires
      setIsNewSignup(true);
      await AsyncStorage.setItem("new_signup_pending_paywall", "true");

      try {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName,
              name: fullName,
            },
          },
        });

        if (error) throw error;
        if (!data.user) return { sessionCreated: false };

        const { error: profileError } = await supabase.from("profiles").upsert(
          {
            id: data.user.id,
            email: data.user.email ?? email,
            name: fullName,
            is_premium: false,
          },
          { onConflict: "id" },
        );

        if (profileError) {
          console.error("Error creating/updating profile:", profileError);
          throw new Error(
            `Account created but profile setup failed: ${profileError.message}. Please contact support.`,
          );
        }

        if (roleIds.length > 0) {
          const userRoles = roleIds.map((roleId) => ({
            user_id: data.user!.id,
            role_id: roleId,
          }));

          const { error: userRolesError } = await supabase
            .from("user_roles")
            .insert(userRoles);

          if (userRolesError) {
            console.error("Error saving user roles:", userRolesError);
            throw new Error(
              `Account created but roles setup failed: ${userRolesError.message}. Please contact support.`,
            );
          }
        }

        // Associate user with school if a valid code was provided
        if (schoolCode) {
          const { data: school } = await supabase
            .from("schools")
            .select("id")
            .eq("school_code", schoolCode)
            .maybeSingle();

          if (school?.id) {
            await supabase.from("school_code_signups").insert({
              user_id: data.user.id,
              school_id: school.id,
            });
          }
        }

        await fetchProfile(data.user.id);
        return { sessionCreated: !!data.session };
      } catch (error) {
        setIsNewSignup(false);
        void AsyncStorage.removeItem("new_signup_pending_paywall");
        throw error;
      }
    },
    [fetchProfile],
  );

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setEntitlement(NONE_ENTITLEMENT);
    setCachedEntitlement(null);
    router.replace("/(auth)/login");
  }, []);

  const deleteAccount = useCallback(async () => {
    await requestAccountDeletion();
    setSession(null);
    setUser(null);
    setProfile(null);
    setEntitlement(NONE_ENTITLEMENT);
    setCachedEntitlement(null);
    router.replace("/(auth)/login");
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    const { count } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("email", email);

    if (!count) {
      throw new Error("No account found with this email address.");
    }

    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) throw error;
  }, []);

  const verifyPasswordResetOtp = useCallback(
    async (email: string, otp: string) => {
      const { error } = await supabase.auth.verifyOtp({
        email,
        token: otp,
        type: "recovery",
      });
      if (error) throw error;
    },
    [],
  );

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
    setPasswordRecoveryLinkStatus("idle");
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;

    setIsPasswordRecovery(false);
    setPasswordRecoveryLinkStatus("idle");
    await supabase.auth.signOut();
  }, []);

  useEffect(() => {
    void ensureAnalyticsCollectionEnabled();
  }, []);

  useEffect(() => {
    void setAnalyticsUserId(user?.id ?? null);
  }, [user?.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      entitlement,
      loading,
      signIn,
      signUp,
      signOut,
      deleteAccount,
      refreshProfile,
      requestPasswordReset,
      verifyPasswordResetOtp,
      updatePassword,
      isPasswordRecovery,
      passwordRecoveryLinkStatus,
      clearPasswordRecovery,
      isNewSignup,
      clearNewSignup,
      pendingNfr,
      markNfrPending,
      clearNfrPending,
    }),
    [
      session,
      user,
      profile,
      entitlement,
      loading,
      signIn,
      signUp,
      signOut,
      deleteAccount,
      refreshProfile,
      requestPasswordReset,
      verifyPasswordResetOtp,
      updatePassword,
      isPasswordRecovery,
      passwordRecoveryLinkStatus,
      clearPasswordRecovery,
      isNewSignup,
      clearNewSignup,
      pendingNfr,
      markNfrPending,
      clearNfrPending,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
