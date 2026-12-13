import { supabase } from "@/lib/supabase";
import type {
  AthleteSchoolAffiliation,
  SchoolRecord,
  SchoolSearchParams,
  SchoolSearchResult,
} from "./types";

const DEFAULT_LIMIT = 50;

function normalizeState(state?: string): string | undefined {
  if (!state) return undefined;
  const clean = state.trim().toUpperCase();
  return clean.length > 0 ? clean : undefined;
}

function normalizeQuery(query?: string): string | undefined {
  if (!query) return undefined;
  const clean = query.trim();
  return clean.length > 0 ? clean : undefined;
}

export async function searchSchools(
  params: SchoolSearchParams = {},
): Promise<SchoolSearchResult> {
  const queryText = normalizeQuery(params.query);
  const state = normalizeState(params.state);
  const limit =
    typeof params.limit === "number" && params.limit > 0
      ? Math.min(params.limit, 100)
      : DEFAULT_LIMIT;

  let query = supabase
    .from("schools")
    .select(
      "id, name, type, colors, mascot, region, association, state, city, country, source, metadata, created_at, updated_at",
      { count: "exact" },
    )
    .order("name", { ascending: true })
    .limit(limit);

  if (queryText) {
    query = query.ilike("name", `%${queryText}%`);
  }

  if (state) {
    query = query.eq("state", state);
  }

  if (params.type) {
    query = query.eq("type", params.type);
  }

  const { data, error, count } = await query;

  if (error) {
    throw error;
  }

  return {
    schools: (data || []) as SchoolRecord[],
    count: count || 0,
  };
}

export async function getSchoolById(schoolId: string): Promise<SchoolRecord | null> {
  const { data, error } = await supabase
    .from("schools")
    .select(
      "id, name, type, colors, mascot, region, association, state, city, country, source, metadata, created_at, updated_at",
    )
    .eq("id", schoolId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (data as SchoolRecord | null) || null;
}

export async function getAthleteSchoolAffiliations(
  athleteId: string,
): Promise<AthleteSchoolAffiliation[]> {
  const { data, error } = await supabase
    .from("athlete_school_affiliations")
    .select(
      "id, athlete_id, school_id, status, approved_by, approved_at, note, created_at, updated_at",
    )
    .eq("athlete_id", athleteId)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return (data || []) as AthleteSchoolAffiliation[];
}
