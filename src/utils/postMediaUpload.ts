import Constants from "expo-constants";
import * as FileSystem from "expo-file-system/legacy";
import { supabase } from "@/lib/supabase";

export type UploadFeedPhotoOptions = {
  /** From `ImagePicker` with `base64: true` (Expo: JPEG payload). */
  base64?: string | null;
};

/** Match `src/lib/supabase.ts` (env + `expo.extra`). */
function getSupabaseRestConfig(): { url: string; anonKey: string } {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<
    string,
    string | undefined
  >;
  const url = (
    process.env.EXPO_PUBLIC_SUPABASE_URL ||
    extra.supabaseUrl ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const anonKey = (
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
    extra.supabaseAnonKey ||
    ""
  ).trim();
  return { url, anonKey };
}

function extFromMime(mime: string | null | undefined): string {
  if (!mime) return "jpg";
  if (mime.includes("png")) return "png";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("gif")) return "gif";
  return "jpg";
}

function normalizeFeedPhotoMeta(
  uri: string,
  mimeType?: string | null,
): { ext: string; contentType: string } {
  const lowerMime = (mimeType || "").toLowerCase();
  const lowerUri = uri.toLowerCase();
  const looksHeic =
    lowerMime.includes("heic") ||
    lowerMime.includes("heif") ||
    lowerUri.includes(".heic") ||
    lowerUri.includes(".heif");
  if (looksHeic) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  const ext = extFromMime(mimeType || undefined);
  const contentType =
    mimeType ||
    (ext === "png"
      ? "image/png"
      : ext === "webp"
        ? "image/webp"
        : ext === "gif"
          ? "image/gif"
          : "image/jpeg");
  return { ext, contentType };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
}

async function readImageAsBase64(
  sourceUri: string,
  base64FromPicker?: string | null,
): Promise<string> {
  if (base64FromPicker && base64FromPicker.length > 0) {
    return base64FromPicker.trim();
  }
  const enc = (FileSystem as any).EncodingType?.Base64 ?? "base64";
  const b64 = await FileSystem.readAsStringAsync(sourceUri.trim(), {
    encoding: enc,
  } as any);
  if (!b64) {
    throw new Error("Could not read photo data from the device.");
  }
  return b64;
}

/**
 * POST raw bytes to Storage REST. Avoids `FileSystem.uploadAsync`, which on iOS often throws
 * `NSURLErrorDomain -1017 cannot parse response` for Supabase’s upload response.
 */
async function uploadObjectViaFetch(
  bucket: string,
  objectPath: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  const { url: baseUrl, anonKey } = getSupabaseRestConfig();
  if (!baseUrl || !anonKey) {
    throw new Error(
      "Missing Supabase URL or anon key. Set EXPO_PUBLIC_* or expo.extra, then rebuild the dev client.",
    );
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error("Sign in to upload photos.");
  }

  // Literal path segments (uuid/posts/file.jpg) — do not encode "/" to "%2F"; Supabase expects real slashes.
  const uploadUrl = `${baseUrl}/storage/v1/object/${bucket}/${objectPath}`;

  const uploadBody = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;

  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: anonKey,
      "Content-Type": contentType,
      "x-upsert": "false",
      "Content-Length": String(bytes.byteLength),
      Accept: "application/json",
    },
    body: uploadBody,
  });

  const text = await res.text();
  if (!res.ok) {
    let detail = text || res.statusText;
    try {
      const j = JSON.parse(text || "{}") as { message?: string; error?: string };
      if (j.message || j.error) detail = j.message || j.error || detail;
    } catch {
      // keep text
    }
    throw new Error(`Photo upload failed (${res.status}): ${detail}`);
  }
}

function publicUrlForHorsePhotoPath(path: string): string {
  const { data } = supabase.storage.from("horse-photos").getPublicUrl(path);
  if (!data?.publicUrl) {
    throw new Error("Upload succeeded but public URL is missing.");
  }
  return data.publicUrl;
}

/**
 * Uploads a feed photo to `horse-photos` under `{userId}/posts/…`.
 * Uses `fetch` + raw bytes (from picker base64 or FileSystem base64 read), not `FileSystem.uploadAsync`,
 * to avoid iOS NSURLError -1017 on Supabase responses.
 */
export async function uploadFeedPhoto(
  userId: string,
  uri: string,
  mimeType?: string | null,
  options?: UploadFeedPhotoOptions,
): Promise<string> {
  const trimmed = uri.trim();
  if (!trimmed) {
    throw new Error("No image selected.");
  }

  const hasPickerBase64 = !!(options?.base64 && options.base64.length > 0);
  const meta = hasPickerBase64
    ? { ext: "jpg", contentType: "image/jpeg" as const }
    : normalizeFeedPhotoMeta(trimmed, mimeType);

  const objectPath = `${userId}/posts/${Date.now()}.${meta.ext}`;

  const base64 = await readImageAsBase64(trimmed, options?.base64);
  const bytes = base64ToUint8Array(base64);
  if (!bytes.byteLength) {
    throw new Error("Image file is empty.");
  }

  try {
    await uploadObjectViaFetch("horse-photos", objectPath, bytes, meta.contentType);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (
      msg.includes("Network request failed") ||
      msg.includes("Failed to connect") ||
      msg.includes("-1017")
    ) {
      throw new Error(
        `${msg} If this persists, confirm EXPO_PUBLIC_SUPABASE_URL / expo.extra.supabaseUrl and rebuild.`,
      );
    }
    throw e;
  }

  return publicUrlForHorsePhotoPath(objectPath);
}
