/**
 * Stable redirect URL for Supabase password recovery emails.
 * Must be listed in Supabase Dashboard → Authentication → URL Configuration → Redirect URLs:
 *   barrelconnect://reset-password
 *
 * If emails still show redirect_to=http://localhost:3000, add the URL above and remove or
 * update the Site URL from localhost to your production value.
 */
export const PASSWORD_RESET_REDIRECT_PATH = "reset-password";

export function getPasswordResetRedirectUrl(): string {
  return `barrelconnect://${PASSWORD_RESET_REDIRECT_PATH}`;
}
