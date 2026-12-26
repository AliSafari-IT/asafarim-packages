/** Answers and request checks for the app's own routes. */
import { AccessDeniedError, type Denied } from "./guard.ts";

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...headers } });
}

/** 401 not signed in, 403 not allowed, 429 used up, 503 could not be checked. The body holds only the reason. */
export function denialResponse(denied: Denied): Response {
  const { reason, quota } = denied;
  const status =
    reason === "anonymous" ? 401 : reason === "quota_exhausted" ? 429 : reason === "unavailable" ? 503 : 403;
  const wait = quota?.resetsAt ? Math.max(1, Math.ceil((quota.resetsAt.getTime() - Date.now()) / 1000)) : null;
  return json(
    status,
    { error: "access_denied", reason, ...(quota ? { quota } : {}) },
    {
      ...(wait === null ? {} : { "retry-after": String(wait) }),
    },
  );
}

/** For a route's `catch`: the answer to a refusal, or null for any other error. */
export function accessErrorResponse(error: unknown): Response | null {
  return error instanceof AccessDeniedError ? denialResponse(error.decision) : null;
}

/** A change must come from the app's own pages: JSON, sent by the same origin. */
export function fromOwnPage(request: Request, origin: string): boolean {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return false;
  const sender = request.headers.get("origin");
  return sender === null ? request.headers.get("sec-fetch-site") === "same-origin" : sender === origin;
}

const MAX_BODY = 16_384;

/** The JSON object of a request, or null. A body that is too large is refused without reading all of it. */
export async function readObject(request: Request): Promise<Record<string, unknown> | null> {
  let text = "";
  let size = 0;
  try {
    const reader = request.body?.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_BODY) {
        await reader?.cancel();
        return null;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const value: unknown = JSON.parse(text + decoder.decode());
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
