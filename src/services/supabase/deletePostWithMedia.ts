import { supabase } from "@/lib/supabase";
import { parseSupabasePublicObjectUrl } from "@/utils/supabaseStorageFromPublicUrl";

const MEDIA_BUCKETS = new Set(["horse-photos", "run-videos"]);

/**
 * Deletes the post row (owner-only), related engagement rows, and removes feed media
 * objects from Storage when URLs match our public buckets (`horse-photos`, `run-videos`).
 */
export async function deletePostWithMedia(
  postId: string,
  userId: string,
): Promise<void> {
  const { data: row, error: selErr } = await supabase
    .from("posts")
    .select("id, user_id, media_urls")
    .eq("id", postId)
    .eq("user_id", userId)
    .maybeSingle();

  if (selErr) throw selErr;
  if (!row) {
    throw new Error("Post not found or you do not have permission to delete it.");
  }

  const urls = Array.isArray(row.media_urls) ? row.media_urls : [];
  for (const raw of urls) {
    if (typeof raw !== "string") continue;
    const ref = parseSupabasePublicObjectUrl(raw);
    if (!ref || !MEDIA_BUCKETS.has(ref.bucket)) continue;
    const { error: stErr } = await supabase.storage
      .from(ref.bucket)
      .remove([ref.path]);
    if (stErr) {
      // Continue: DB delete should still succeed; orphaned objects are acceptable vs blocking UX
      console.warn("[deletePostWithMedia] storage remove:", stErr.message);
    }
  }

  await supabase.from("post_likes").delete().eq("post_id", postId);
  await supabase.from("post_bookmarks").delete().eq("post_id", postId);
  await supabase.from("post_comments").delete().eq("post_id", postId);

  const { data: deleted, error: delErr } = await supabase
    .from("posts")
    .delete()
    .eq("id", postId)
    .eq("user_id", userId)
    .select("id");

  if (delErr) throw delErr;
  if (!deleted?.length) {
    throw new Error("Post could not be deleted.");
  }
}
