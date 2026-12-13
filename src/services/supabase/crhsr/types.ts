export type SchoolType = "college" | "high_school";

export type SchoolRecord = {
  id: string;
  name: string;
  type: SchoolType;
  colors: string | null;
  mascot: string | null;
  region: string | null;
  association: string | null;
  state: string | null;
  city: string | null;
  country: string | null;
  source: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
  updated_at: string;
};

export type SchoolSearchParams = {
  query?: string;
  state?: string;
  type?: SchoolType;
  limit?: number;
};

export type SchoolSearchResult = {
  schools: SchoolRecord[];
  count: number;
};

export type AthleteSchoolAffiliation = {
  id: string;
  athlete_id: string;
  school_id: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  approved_by: string | null;
  approved_at: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};

// ---------------------------------------------------------------------------
// Coach self-service: school creation, coach verification, affiliations
// ---------------------------------------------------------------------------

export type StaffRole = "coach" | "assistant_coach" | "admin" | "staff";

export type CreateSchoolInput = {
  name: string;
  type: SchoolType;
  state?: string | null;
  city?: string | null;
  association?: string | null;
  colors?: string | null;
  mascot?: string | null;
  region?: string | null;
  website?: string | null;
  /** School email domain used to gate coach verification, e.g. "wtamu.edu". */
  email_domain?: string | null;
};

/** A row from school_staff joined with the school's name for display. */
export type MyStaffRole = {
  id: string;
  school_id: string;
  school_name: string;
  school_type: SchoolType | null;
  role: StaffRole;
  is_verified: boolean;
  created_at: string;
};

export type StartCoachVerificationInput = {
  schoolId: string;
  email: string;
  role?: StaffRole;
  schoolName?: string;
};

export type StartCoachVerificationResult = {
  requestId: string | null;
  expiresAt: string | null;
  emailed: boolean;
  emailError?: string | null;
};

export type CreateTeamInput = {
  name: string;
  description?: string | null;
  schoolId?: string | null;
};

/** A lightweight profile shape used when showing who requested something. */
export type RequesterProfile = {
  id: string;
  full_name: string | null;
  name: string | null;
  avatar_url: string | null;
};

export type PendingSchoolAffiliation = {
  id: string;
  athlete_id: string;
  school_id: string;
  status: AthleteSchoolAffiliation["status"];
  note: string | null;
  created_at: string;
  athlete: RequesterProfile | null;
  school_name?: string | null;
};

export type MySchoolAffiliation = AthleteSchoolAffiliation & {
  school_name: string | null;
  school_type: SchoolType | null;
};

export type TeamJoinRequest = {
  id: string;
  team_id: string;
  user_id: string;
  message: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  created_at: string;
  requester: RequesterProfile | null;
  team_name?: string | null;
};

export type SchoolTeamSummary = {
  id: string;
  name: string;
  description: string | null;
  team_type: "school" | "custom";
  member_count: number;
};

export type SchoolRosterMember = {
  affiliation_id: string;
  athlete_id: string;
  full_name: string | null;
  name: string | null;
  avatar_url: string | null;
  status: AthleteSchoolAffiliation["status"];
};
