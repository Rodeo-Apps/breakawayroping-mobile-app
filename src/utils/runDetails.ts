export const RD_ASSOCIATION_OPTIONS = [
  { label: "WPRA", value: "WPRA" },
  { label: "NBHA", value: "NBHA" },
  { label: "PRCA", value: "PRCA" },
  { label: "IPRA", value: "IPRA" },
  { label: "AQHA", value: "AQHA" },
  { label: "4-H", value: "4-H" },
  { label: "Open / Jackpot", value: "open_jackpot" },
  { label: "Other", value: "other" },
] as const;

export type T_RUN_DETAILS = {
  rd_association?: string | null;
  rd_association_other?: string | null;
  rd_event_name?: string | null;
  rd_city?: string | null;
  rd_state?: string | null;
  rd_run_date?: string | null;
  rd_horse_name?: string | null;
  rd_placement?: string | null;
  rd_run_time_seconds?: number | null;
  rd_notes?: string | null;
};

function associationLabel(value?: string | null, other?: string | null): string | null {
  if (!value) return null;
  if (value === "other") return other?.trim() || "Other";
  if (value === "open_jackpot") return "Open / Jackpot";
  return value;
}

export function formatRunTime(seconds?: number | null): string | null {
  if (seconds == null || Number.isNaN(Number(seconds))) return null;
  return `${Number(seconds).toFixed(3)}s`;
}

export function hasRunDetails(post?: T_RUN_DETAILS | null): boolean {
  if (!post) return false;
  return Boolean(
    post.rd_association ||
      post.rd_association_other ||
      post.rd_event_name ||
      post.rd_city ||
      post.rd_state ||
      post.rd_run_date ||
      post.rd_horse_name ||
      post.rd_placement ||
      post.rd_run_time_seconds != null ||
      post.rd_notes,
  );
}

export function formatRunDetailSummary(post?: T_RUN_DETAILS | null): string {
  if (!post) return "";
  const location = [post.rd_city, post.rd_state]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
  const parts = [
    associationLabel(post.rd_association, post.rd_association_other),
    post.rd_event_name?.trim() || null,
    location || null,
    post.rd_placement?.trim() || null,
    formatRunTime(post.rd_run_time_seconds),
    post.rd_horse_name?.trim() || null,
  ].filter((part): part is string => Boolean(part));
  return parts.join(" • ");
}

export function emptyRunDetails(): T_RUN_DETAILS {
  return {
    rd_association: "",
    rd_association_other: "",
    rd_event_name: "",
    rd_city: "",
    rd_state: "",
    rd_run_date: "",
    rd_horse_name: "",
    rd_placement: "",
    rd_run_time_seconds: null,
    rd_notes: "",
  };
}

export function runDetailsPayload(details: T_RUN_DETAILS): T_RUN_DETAILS {
  const association = details.rd_association?.trim() || null;
  const timeRaw = details.rd_run_time_seconds;
  const time =
    timeRaw == null || timeRaw === ("" as unknown)
      ? null
      : Number(timeRaw);
  return {
    rd_association: association,
    rd_association_other:
      association === "other"
        ? details.rd_association_other?.trim() || null
        : null,
    rd_event_name: details.rd_event_name?.trim() || null,
    rd_city: details.rd_city?.trim() || null,
    rd_state: details.rd_state?.trim() || null,
    rd_run_date: details.rd_run_date?.trim() || null,
    rd_horse_name: details.rd_horse_name?.trim() || null,
    rd_placement: details.rd_placement?.trim() || null,
    rd_run_time_seconds:
      time == null || Number.isNaN(time) ? null : Number(time.toFixed(3)),
    rd_notes: details.rd_notes?.trim() || null,
  };
}
