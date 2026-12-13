/**
 * Ownership guard for objects the analysis functions sign with the service role.
 *
 * The functions accept frame paths/URLs from the caller and sign them with the
 * service role so OpenAI can read them. Without this check a signed-in user
 * could pass someone else's object path and have it sent to the model. Every
 * app upload path starts with the uploader's user id (`{uid}/...`), so we only
 * sign objects in the expected bucket under the caller's own prefix.
 */
export type StorageRef = { bucket: string; path: string };

export function isOwnedStorageRef(
  ref: StorageRef | null,
  expectedBucket: string,
  ownerId: string,
): boolean {
  if (!ref || !ownerId) return false;
  if (ref.bucket !== expectedBucket) return false;
  let path: string;
  try {
    path = decodeURIComponent(ref.path);
  } catch {
    return false;
  }
  if (path.includes("..") || path.includes("\\") || path.startsWith("/")) return false;
  return path.startsWith(`${ownerId}/`);
}
