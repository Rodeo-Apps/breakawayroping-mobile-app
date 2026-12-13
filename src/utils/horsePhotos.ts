import { supabase } from "@/lib/supabase";

/**
 * `primary_photo` in the DB may be a storage object path (e.g. `userId/file.jpg`)
 * or, from older clients, a full public URL. Normalize to a displayable https URL.
 */
export function resolveHorsePhotoUrl(
  primaryPhoto: string | null | undefined,
): string | null {
  if (primaryPhoto == null) return null;
  const raw = String(primaryPhoto).trim();
  if (raw === "") return null;

  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return raw;
  }

  let path = raw.replace(/^\/+/, "");
  // If the path was stored with a bucket prefix, strip it so getPublicUrl isn't wrong.
  if (path.startsWith("horse-photos/")) {
    path = path.slice("horse-photos/".length);
  }
  const { data } = supabase.storage.from("horse-photos").getPublicUrl(path);
  return data?.publicUrl ?? null;
}
