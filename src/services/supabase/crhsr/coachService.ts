import { supabase } from "@/lib/supabase";
import type {
  CreateSchoolInput,
  CreateTeamInput,
  MyStaffRole,
  SchoolRecord,
  StaffRole,
  StartCoachVerificationInput,
  StartCoachVerificationResult,
} from "./types";

const SCHOOL_COLUMNS =
  "id, name, type, colors, mascot, region, association, state, city, country, source, metadata, created_at, updated_at";

/**
 * Create a brand-new school page (self-service). The creator is expected to
 * immediately claim a staff role and verify via the email-code flow.
 */
export async function createSchool(input: CreateSchoolInput): Promise<SchoolRecord> {
  const metadata: Record<string, any> = {};
  if (input.website) metadata.website = input.website.trim();
  // email_domain is set by BarrelConnect (seed or admin), never by the person
  // creating the school. A self-chosen domain let anyone verify as that school.

  const { data, error } = await supabase
    .from("schools")
    .insert({
      name: input.name.trim(),
      type: input.type,
      state: input.state?.trim().toUpperCase() || null,
      city: input.city?.trim() || null,
      association: input.association?.trim() || null,
      colors: input.colors?.trim() || null,
      mascot: input.mascot?.trim() || null,
      region: input.region?.trim() || null,
      metadata,
      source: "coach_created",
    })
    .select(SCHOOL_COLUMNS)
    .single();

  if (error) throw error;
  return data as SchoolRecord;
}

/**
 * Claim an (unverified) staff role on a school for the current user. Idempotent
 * via the unique (school_id, user_id, role) constraint.
 */
export async function claimSchoolStaff(
  schoolId: string,
  role: StaffRole = "coach",
): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("school_staff")
    .upsert(
      { school_id: schoolId, user_id: uid, role, is_verified: false },
      { onConflict: "school_id,user_id,role", ignoreDuplicates: true },
    );
  if (error) throw error;
}

/**
 * Start coach verification: issues a 6-digit code, emailed to the school email
 * via the `send-coach-verification` edge function. The code is never returned
 * to the client. Returns the request id used later in confirmCoachVerification.
 */
export async function startCoachVerification(
  input: StartCoachVerificationInput,
): Promise<StartCoachVerificationResult> {
  const { data, error } = await supabase.functions.invoke("send-coach-verification", {
    body: {
      school_id: input.schoolId,
      email: input.email.trim(),
      role: input.role ?? "coach",
      school_name: input.schoolName,
    },
  });
  if (error) {
    // Surface server-provided error messages where possible.
    const ctx: any = (error as any)?.context;
    let message = error.message;
    try {
      if (ctx && typeof ctx.json === "function") {
        const body = await ctx.json();
        if (body?.error) message = body.error;
      }
    } catch {
      /* ignore */
    }
    throw new Error(message || "Failed to send verification code");
  }
  return {
    requestId: data?.request_id ?? null,
    expiresAt: data?.expires_at ?? null,
    emailed: Boolean(data?.emailed),
    emailError: data?.email_error ?? null,
  };
}

/**
 * Confirm a coach verification code. Returns true when verified, false when the
 * code is wrong. Throws when the request is expired / exhausted attempts.
 */
export async function confirmCoachVerification(
  requestId: string,
  code: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("confirm_coach_verification", {
    p_request_id: requestId,
    p_code: code.trim(),
  });
  if (error) throw error;
  return Boolean(data);
}

/** Returns the current user's staff roles, joined with the school name. */
export async function getMyStaffRoles(): Promise<MyStaffRole[]> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return [];

  const { data, error } = await supabase
    .from("school_staff")
    .select("id, school_id, role, is_verified, created_at, schools(name, type)")
    .eq("user_id", uid)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: row.id,
    school_id: row.school_id,
    school_name: row.schools?.name ?? "Unknown school",
    school_type: row.schools?.type ?? null,
    role: row.role,
    is_verified: row.is_verified,
    created_at: row.created_at,
  }));
}

/** Create a coaching team. A school team requires a schoolId; custom must not. */
export async function createTeamForCoach(input: CreateTeamInput) {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("You must be signed in.");

  const isSchool = Boolean(input.schoolId);
  const { data, error } = await supabase
    .from("coaching_teams")
    .insert({
      name: input.name.trim(),
      description: input.description?.trim() || null,
      team_type: isSchool ? "school" : "custom",
      school_id: input.schoolId ?? null,
      owner_id: uid,
    })
    .select("id, name, description, team_type, school_id, owner_id, created_at, updated_at")
    .single();

  if (error) throw error;
  return data;
}
