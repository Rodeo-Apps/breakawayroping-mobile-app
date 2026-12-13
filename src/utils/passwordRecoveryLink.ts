import { getQueryParams } from "expo-auth-session/build/QueryParams";

export type PasswordRecoveryLinkParams = {
  code: string | null;
  tokenHash: string | null;
  accessToken: string | null;
  refreshToken: string | null;
};

export type PasswordRecoveryLinkStatus =
  | "idle"
  | "processing"
  | "success"
  | "error";

export function parseFragmentParams(url: string): Record<string, string> {
  const idx = url.indexOf("#");
  if (idx === -1) return {};
  const fragment = url.slice(idx + 1);
  const params = new URLSearchParams(fragment);
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

export function isPasswordRecoveryUrl(url: string): boolean {
  const normalized = (url || "").toLowerCase();
  if (
    normalized.includes("reset-password") ||
    normalized.includes("type=recovery") ||
    normalized.includes("/auth/v1/verify")
  ) {
    return true;
  }

  const fragment = parseFragmentParams(url);
  return fragment.type === "recovery" && Boolean(fragment.access_token);
}

function pickParam(
  params: Record<string, string | undefined>,
  key: string,
): string | null {
  const value = params[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Parses query string and URL hash (#access_token=...) from deep links. */
export function extractPasswordRecoveryParams(url: string): PasswordRecoveryLinkParams {
  const { params, errorCode } = getQueryParams(url);
  if (errorCode) {
    throw new Error(errorCode);
  }

  const fragment = parseFragmentParams(url);

  return {
    code: pickParam(params, "code") ?? fragment.code ?? null,
    tokenHash: pickParam(params, "token_hash") ?? fragment.token_hash ?? null,
    accessToken:
      pickParam(params, "access_token") ?? fragment.access_token ?? null,
    refreshToken:
      pickParam(params, "refresh_token") ?? fragment.refresh_token ?? null,
  };
}

export function hasPasswordRecoveryCredentials(
  params: PasswordRecoveryLinkParams,
): boolean {
  return Boolean(
    params.code ||
      params.tokenHash ||
      (params.accessToken && params.refreshToken),
  );
}
