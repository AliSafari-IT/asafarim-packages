/**
 * The browser's side of the package's own routes: typed errors, the passkey ceremonies. No React in here. Imported by
 * `./react`.
 */
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";

import { type ErrorKey, T } from "./strings.ts";

export class ApiError extends Error {
  constructor(
    readonly key: ErrorKey,
    readonly status: number,
    /** Seconds to wait before the server accepts this again, when it said so. */
    readonly retryAfter: number | null = null,
    /** The whole answer, for a route that says more. */
    readonly body: Record<string, unknown> = {},
  ) {
    super(key);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A usable number of seconds from an answer, or null. At most a day: the longest limit of the server. */
export function seconds(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(Math.ceil(v), 86_400) : null;
}

function errorKey(code: unknown): ErrorKey {
  if (code === "no_challenge") return "challenge_expired";
  return typeof code === "string" && Object.hasOwn(T.en.errors, code) ? (code as ErrorKey) : "other";
}

async function request<R>(url: string, init: RequestInit): Promise<R> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "same-origin", ...init });
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new ApiError("unavailable", 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const body = isRecord(data) ? data : {};
    throw new ApiError(errorKey(body.error), res.status, seconds(body.retryAfter), body);
  }
  // A 200 that is not our JSON (a proxy's page, a cut-off answer) is a failure, not an empty success.
  if (!isRecord(data)) throw new ApiError("other", res.status);
  return data as R;
}

export const get = <R>(basePath: string, route: string, signal?: AbortSignal) =>
  request<R>(`${basePath}${route}`, { signal });

export const post = <R>(basePath: string, route: string, body: unknown = {}) =>
  request<R>(`${basePath}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

type AuthOptions = Parameters<typeof startAuthentication>[0]["optionsJSON"];
type RegOptions = Parameters<typeof startRegistration>[0]["optionsJSON"];

/** Why the browser's passkey prompt ended without a passkey. */
function promptError(err: unknown): ApiError {
  switch ((err as { name?: unknown } | null)?.name) {
    // Closed, timed out, or no matching passkey: browsers deliberately don't say which.
    case "NotAllowedError":
    case "AbortError":
      return new ApiError("passkey_cancelled", 0);
    case "InvalidStateError":
      return new ApiError("passkey_exists", 0);
    case "NotSupportedError":
    case "ConstraintError":
    case "SecurityError":
      return new ApiError("passkey_unavailable", 0);
    default:
      return new ApiError("passkey_failed", 0);
  }
}

/** One passkey ceremony against the app's handlers: options, the browser's prompt, verify. */
export async function passkeyCeremony<R>(basePath: string, kind: "login" | "confirm", extra: object = {}): Promise<R> {
  if (!browserSupportsWebAuthn()) throw new ApiError("no_webauthn", 0);
  const { options } = await post<{ options: AuthOptions }>(basePath, `/passkey/${kind}/options`);
  let response;
  try {
    response = await startAuthentication({ optionsJSON: options });
  } catch (err) {
    throw promptError(err);
  }
  return post<R>(basePath, `/passkey/${kind}/verify`, { response, ...extra });
}

export async function addPasskey(basePath: string): Promise<{ signInRequired?: boolean }> {
  if (!browserSupportsWebAuthn()) throw new ApiError("no_webauthn", 0);
  const { options } = await post<{ options: RegOptions }>(basePath, "/passkey/register/options");
  let response;
  try {
    response = await startRegistration({ optionsJSON: options });
  } catch (err) {
    throw promptError(err);
  }
  return post<{ signInRequired?: boolean }>(basePath, "/passkey/register/verify", { response });
}

/**
 * Step-up: re-checks one of the signed-in user's passkeys on the current session, so a sensitive action that needs a
 * recent passkey check can go ahead. Resolves true when confirmed; false when cancelled or refused.
 */
export async function confirmPasskey(basePath = "/api/auth"): Promise<boolean> {
  try {
    await passkeyCeremony(basePath, "confirm");
    return true;
  } catch {
    return false;
  }
}
