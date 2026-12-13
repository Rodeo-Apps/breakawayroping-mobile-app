import { PROFANITY_TERMS } from "@/constants/profanityTerms";

const LEET_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[@4]/g, "a"],
  [/8/g, "b"],
  [/3/g, "e"],
  [/6/g, "g"],
  [/[!1]/g, "i"],
  [/0/g, "o"],
  [/[$5]/g, "s"],
  [/7/g, "t"],
  [/\+/g, "t"],
  [/2/g, "z"],
];

const PROFANITY_SET = new Set(PROFANITY_TERMS);

const WORD_TOKEN = /[a-zA-Z0-9@$!01345678+]+/g;

export function normalizeForProfanityCheck(input: string): string {
  let value = input.toLowerCase();
  for (const [pattern, replacement] of LEET_REPLACEMENTS) {
    value = value.replace(pattern, replacement);
  }
  value = value.replace(/[^a-z]/g, "");
  value = value.replace(/(.)\1{2,}/g, "$1");
  return value;
}

function isProfaneToken(token: string): boolean {
  const normalized = normalizeForProfanityCheck(token);
  if (!normalized) return false;
  if (PROFANITY_SET.has(normalized)) return true;

  return PROFANITY_TERMS.some((term) => {
    if (term.length < 4) return false;
    return normalized.startsWith(term);
  });
}

function maskToken(token: string): string {
  return "*".repeat(token.length);
}

/** Replaces profane words with asterisks, preserving length and surrounding punctuation. */
export function maskProfanity(text: string): string {
  if (!text) return text;

  return text.replace(WORD_TOKEN, (token) =>
    isProfaneToken(token) ? maskToken(token) : token,
  );
}
