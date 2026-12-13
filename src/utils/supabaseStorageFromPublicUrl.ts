/**
 * Parses a Supabase Storage **public** object URL into bucket + object path
 * (path without bucket prefix), for use with `storage.from(bucket).remove([path])`.
 */
export function parseSupabasePublicObjectUrl(
  url: string,
): { bucket: string; path: string } | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const marker = "/storage/v1/object/public/";
    const idx = u.pathname.indexOf(marker);
    if (idx === -1) return null;
    const rest = u.pathname.slice(idx + marker.length);
    const slash = rest.indexOf("/");
    if (slash < 1) return null;
    const bucket = rest.slice(0, slash);
    const path = decodeURIComponent(rest.slice(slash + 1).replace(/^\/+/, ""));
    if (!bucket || !path) return null;
    return { bucket, path };
  } catch {
    return null;
  }
}
