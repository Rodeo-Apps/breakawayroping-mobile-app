import { supabase } from "@/lib/supabase";

/**
 * Permanently deletes the signed-in user via Edge Function (DB cleanup + auth removal).
 * Clears the local session afterward.
 */
export async function requestAccountDeletion(): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("You must be signed in to delete your account.");
  }

  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!baseUrl || !anonKey) {
    throw new Error("App is not configured for account deletion.");
  }

  const functionUrl = `${baseUrl}/functions/v1/delete-user-account`;
  const response = await fetch(functionUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: anonKey,
      "Content-Type": "application/json",
    },
  });

  const raw = await response.text();
  let parsed: { error?: string; success?: boolean } = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    parsed = {};
  }

  if (!response.ok) {
    throw new Error(
      parsed.error || raw || `Account deletion failed (${response.status})`,
    );
  }

  await supabase.auth.signOut();
}
