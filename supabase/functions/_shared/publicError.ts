/**
 * Turn an internal error into a message that is safe to show the rider.
 * Upstream (OpenAI) and database error text stays in the function logs only.
 */
const INTERNAL_PATTERNS = [/openai/i, /^failed to /i, /parse/i, /json/i, /environment variable/i, /refusal/i];

export const GENERIC_ANALYSIS_ERROR =
  "The analysis could not be completed right now. Please try again in a few minutes.";

export function publicErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (!message) return GENERIC_ANALYSIS_ERROR;
  return INTERNAL_PATTERNS.some((p) => p.test(message)) ? GENERIC_ANALYSIS_ERROR : message;
}
