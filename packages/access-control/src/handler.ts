import type { AccessAdmin } from "./admin.ts";
import type { Guard } from "./guard.ts";
import { accessErrorResponse, fromOwnPage, json, readObject } from "./http.ts";
import { ACTIVATION_STATUSES, AccessConfigError, type ActivationStatus, type Policy } from "./policy.ts";
import type { ActivationChange, ActivationStore } from "./stores.ts";

export interface AccessHandlerOptions<A extends string, Q extends string> {
  /** The app's own origin, exactly: `https://app.example`. Changes from anywhere else are refused. */
  origin: string;
  /** Default `/api/access`. */
  basePath?: string;
  guard: Guard<A, Q>;
  policy: Policy<A, Q>;
  activation: ActivationStore;
  /** Leave out when the app has no administration page. */
  admin?: AccessAdmin<Q>;
  /** Names to show to an administrator, such as the e-mail address. Without it they see ids. */
  describeUsers?(userIds: string[]): Promise<Record<string, string>>;
  /** Somebody asked for access, for example to tell the administrators. */
  onRequest?(change: ActivationChange): void | Promise<void>;
  onError?(error: unknown, context: string): void;
  now?(): Date;
}

/**
 * The routes behind the React components. `GET me`, `GET usage`, `POST request`, and for administrators
 * `GET admin/people`, `GET admin/history`, `GET admin/usage`, `POST admin/status` and `POST admin/limit`.
 */
export function createAccessHandler<A extends string, Q extends string>(
  o: AccessHandlerOptions<A, Q>,
): (request: Request) => Promise<Response> {
  if (new URL(o.origin).origin !== o.origin) throw new AccessConfigError("origin must be like https://app.example");
  const basePath = (o.basePath ?? "/api/access").replace(/\/+$/, "");
  const onError = (error: unknown, context: string) => {
    if (o.onError) o.onError(error, context);
    else console.error(`[access-control] ${context}: ${error instanceof Error ? error.name : "error"}`);
  };
  const isStatus = (v: unknown): v is ActivationStatus => ACTIVATION_STATUSES.includes(v as ActivationStatus);
  const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
  const invalid = () => json(400, { error: "invalid_request" });

  async function namesOf(ids: string[]) {
    const names = (ids.length > 0 && (await o.describeUsers?.([...new Set(ids)]))) || {};
    return (id: string) => (Object.hasOwn(names, id) ? names[id]! : null);
  }

  async function described<T extends { userId: string }>(rows: T[]) {
    const names = await namesOf(rows.map((r) => r.userId));
    return rows.map((r) => ({ ...r, name: names(r.userId) }));
  }

  async function get(route: string, request: Request, query: URLSearchParams): Promise<Response> {
    if (route === "/me") {
      const { userId, status, actions } = await o.guard.overview(request);
      const open = Object.entries(actions).map(([name, d]) => [
        name,
        d.allowed ? { allowed: true } : { allowed: false, reason: d.reason, ...(d.quota ? { quota: d.quota } : {}) },
      ]);
      return json(200, { signedIn: userId !== null, status, actions: Object.fromEntries(open) });
    }
    if (route === "/usage") {
      if (!(await o.guard.identify(request))) return json(401, { error: "access_denied", reason: "anonymous" });
      return json(200, { quotas: await o.guard.usage(request) });
    }
    if (route === "/admin/people" && o.admin) {
      const status = query.get("status") ?? undefined;
      const offset = Number(query.get("offset") ?? 0);
      if ((status !== undefined && !isStatus(status)) || !Number.isSafeInteger(offset) || offset < 0) return invalid();
      const people = await o.admin.list(request, { ...(status ? { status } : {}), offset });
      return json(200, { people: await described(people) });
    }
    if (route === "/admin/history" && o.admin) {
      const userId = query.get("userId");
      if (!isId(userId)) return invalid();
      const history = await o.admin.history(request, userId);
      // `system` and `erased` are no accounts, so the app is not asked for their names.
      const names = await namesOf(history.map((h) => h.actorId).filter((id) => id !== "system" && id !== "erased"));
      return json(200, { history: history.map((h) => ({ ...h, actorName: names(h.actorId) })) });
    }
    if (route === "/admin/usage" && o.admin) {
      const userId = query.get("userId");
      if (!isId(userId)) return invalid();
      return json(200, { quotas: await o.admin.usage(request, userId) });
    }
    return json(404, { error: "not_found" });
  }

  async function post(route: string, request: Request): Promise<Response> {
    if (!fromOwnPage(request, o.origin)) return json(403, { error: "bad_origin" });
    const body = await readObject(request);
    if (!body) return invalid();
    if (route === "/request") {
      const { message } = body;
      if (message !== undefined && (typeof message !== "string" || message.length > 1000)) return invalid();
      const userId = await o.guard.identify(request);
      if (!userId) return json(401, { error: "access_denied", reason: "anonymous" });
      const now = o.now?.() ?? new Date();
      const result = await o.activation.request({ userId, message: message?.trim() || null, now });
      if (!result.ok) return json(200, { status: result.status });
      try {
        await o.onRequest?.(result.change);
      } catch (error) {
        onError(error, "onRequest failed");
      }
      return json(200, { status: result.change.to });
    }
    if (route === "/admin/status" && o.admin) {
      const { userId, to, reason, expected } = body;
      if (!isId(userId) || !isStatus(to) || (expected !== undefined && !isStatus(expected))) return invalid();
      if (reason !== undefined && (typeof reason !== "string" || reason.length > 1000)) return invalid();
      const result = await o.admin.setStatus(request, {
        userId,
        to,
        ...(reason ? { reason } : {}),
        ...(expected ? { expected } : {}),
      });
      if (result.ok) return json(200, { status: result.change.to });
      if ("error" in result) return json(409, { error: result.error });
      return json(409, { error: "status_changed", status: result.status });
    }
    if (route === "/admin/limit" && o.admin) {
      const { userId, quota, limit } = body;
      const rule = typeof quota === "string" ? o.policy.quotas.get(quota) : undefined;
      if (!rule || (rule.per === "user" ? !isId(userId) : userId !== null)) return invalid();
      if (limit !== null && (!Number.isSafeInteger(limit) || (limit as number) < 0)) return invalid();
      await o.admin.setLimit(request, {
        userId: userId as string | null,
        quota: quota as Q,
        limit: limit as number | null,
      });
      return json(200, { ok: true });
    }
    return json(404, { error: "not_found" });
  }

  return async (request) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${basePath}/`)) return json(404, { error: "not_found" });
    const route = url.pathname.slice(basePath.length);
    try {
      if (request.method === "GET") return await get(route, request, url.searchParams);
      if (request.method === "POST") return await post(route, request);
      return json(405, { error: "method_not_allowed" }, { allow: "GET, POST" });
    } catch (error) {
      const denied = accessErrorResponse(error);
      if (denied) return denied;
      onError(error, `${request.method} ${route} failed`);
      return json(503, { error: "unavailable" });
    }
  };
}
