/**
 * Auth + storage helpers shared by the analysis edge functions.
 *
 * Two bugs these exist to prevent:
 *
 * 1. Calling an auth.uid()-based RPC on a service-role client. The service role
 *    has no JWT, so auth.uid() is NULL, is_team_staff() returns false, and the
 *    function rejects every caller including the real coach. Use
 *    `createUserClient()` for permission checks and keep the service-role
 *    client for writes.
 *
 * 2. Handing OpenAI a public storage URL. Since migration 098 the media buckets
 *    are private, so those URLs 400. `toSignedUrl()` turns a stored path — or a
 *    legacy public URL — into a short-lived signed one.
 */
// @ts-ignore - Deno edge runtime import
import { createClient } from "npm:@supabase/supabase-js@2";
import { isOwnedStorageRef } from "./storageScope.ts";

declare const Deno: any;

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Client-Info, Apikey",
};

export type SupabaseClient = ReturnType<typeof createClient>;

export const createServiceClient = (): SupabaseClient =>
  createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

/**
 * A client that acts as the caller, so auth.uid() resolves inside RPCs and RLS.
 * Requires the anon key; SUPABASE_ANON_KEY is injected by Supabase at runtime.
 */
export const createUserClient = (authHeader: string): SupabaseClient =>
  createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );

export type AuthedCaller = {
  userId: string;
  authHeader: string;
  service: SupabaseClient;
  asUser: SupabaseClient;
};

/** Validate the bearer token and return both clients. Throws when unauthenticated. */
export async function authenticate(req: Request): Promise<AuthedCaller> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) throw new Error("Missing authorization header");

  const service = createServiceClient();
  const token = authHeader.replace("Bearer ", "");
  const {
    data: { user },
    error,
  } = await service.auth.getUser(token);
  if (error || !user) throw new Error("Unauthorized");

  return {
    userId: user.id,
    authHeader,
    service,
    asUser: createUserClient(authHeader),
  };
}

/**
 * Run a boolean RPC as the caller. Any error is treated as "no" — a permission
 * check must never fail open.
 */
export async function callerHasPermission(
  asUser: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<boolean> {
  const { data, error } = await asUser.rpc(fn, args);
  if (error) {
    console.error(`permission rpc ${fn} failed:`, error.message);
    return false;
  }
  return data === true;
}

const PUBLIC_MARKER = "/storage/v1/object/public/";
const SIGN_MARKER = "/storage/v1/object/sign/";

/** Split a stored URL or bare path into { bucket, path }, or null if unusable. */
export function parseStorageRef(
  value: string,
  defaultBucket?: string,
): { bucket: string; path: string } | null {
  if (!value) return null;

  for (const marker of [PUBLIC_MARKER, SIGN_MARKER]) {
    const at = value.indexOf(marker);
    if (at !== -1) {
      const rest = value.slice(at + marker.length).split("?")[0];
      const slash = rest.indexOf("/");
      if (slash <= 0) return null;
      return { bucket: rest.slice(0, slash), path: rest.slice(slash + 1) };
    }
  }

  // Already a bare object path.
  if (!value.startsWith("http") && defaultBucket) {
    return { bucket: defaultBucket, path: value.replace(/^\/+/, "") };
  }
  return null;
}

/** True when the object lives in the caller's own folder of video-frames. */
export function isCallerFramePath(path: string, userId: string): boolean {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    decoded = path;
  }
  decoded = decoded.replace(/^\/+/, "");
  return decoded.startsWith(`${userId}/`);
}

/**
 * Short-lived signed URL. When ownerUserId is set, only objects under that
 * user's folder in video-frames are signed. Client-supplied paths in any
 * other bucket or folder are refused.
 */
export async function toSignedUrl(
  service: SupabaseClient,
  value: string,
  defaultBucket: string,
  expiresInSeconds = 900,
  ownerUserId?: string,
): Promise<string | null> {
  const ref = parseStorageRef(value, defaultBucket);
  if (ownerUserId) {
    if (
      !ref ||
      ref.bucket !== "video-frames" ||
      !isCallerFramePath(ref.path, ownerUserId)
    ) {
      console.error("Refusing to sign frame outside the caller folder");
      return null;
    }
  }
  if (!ref) return value.startsWith("http") ? value : null;

  const { data, error } = await service.storage
    .from(ref.bucket)
    .createSignedUrl(ref.path, expiresInSeconds);

  if (error || !data?.signedUrl) {
    console.error(`Failed to sign ${ref.bucket}/${ref.path}:`, error?.message);
    return null;
  }
  return data.signedUrl;
}

/**
 * Sign a whole list, dropping anything that could not be signed. Only objects
 * in `defaultBucket` under `{ownerId}/` are signed; external URLs and other
 * users' objects are dropped (see storageScope.ts).
 */
export async function signAll(
  service: SupabaseClient,
  values: string[],
  defaultBucket: string,
  ownerId: string,
  expiresInSeconds = 900,
  ownerUserId?: string,
): Promise<string[]> {
  const signed = await Promise.all(
    values.map((v) =>
      toSignedUrl(service, v, defaultBucket, expiresInSeconds, ownerUserId),
    ),
  );
  return signed.filter((v): v is string => typeof v === "string" && v.length > 0);
}
