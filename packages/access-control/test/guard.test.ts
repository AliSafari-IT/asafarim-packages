import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createAccessAdmin } from "../src/admin.ts";
import { type DenialReason, definePolicy } from "../src/index.ts";
import {
  type Pool,
  erasePerson,
  exportPerson,
  migrate,
  postgresStores,
  purgeUsage,
  recordUsage,
} from "../src/postgres.ts";
import {
  AccessDeniedError,
  type DecisionEvent,
  type Guard,
  accessErrorResponse,
  createAccessHandler,
  createGuard,
  trustedUser,
} from "../src/server.ts";
import { ADMIN_URL, testDatabase } from "./database.ts";

const ORIGIN = "https://app.example";
const policy = definePolicy({
  roles: { admin: ["people.manage"] },
  quotas: {
    runs: { limit: 3, per: "user", period: "day" },
    money: { limit: 1000, per: "app", period: "month" },
    active: { limit: 1, per: "user", period: "active", staleAfterMinutes: 60 },
    bytes: { limit: 100, per: "user", period: "total" },
  },
  actions: {
    "page.read": { access: "public" },
    "demo.run": { access: "public", quotas: ["money"] },
    "report.read": { access: "approved" },
    "report.run": { access: "approved", quotas: ["runs", "money"] },
    "video.render": { access: "approved", quotas: ["active"] },
    "file.store": { access: "approved", quotas: ["bytes"] },
    "invoice.send": { access: "approved", profile: true },
    "people.manage": { access: "signed-in", permission: "people.manage" },
  },
});

describe.skipIf(!ADMIN_URL)("access control on PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof testDatabase>>;
  let pool: pg.Pool;
  let now: Date;
  let guard: ReturnType<typeof make>;
  let stores: ReturnType<typeof postgresStores>;
  const events: DecisionEvent[] = [];
  const errors: string[] = [];
  const disabled = new Set<string>();

  const as = (id: string | null, init: RequestInit = {}, path = "/") =>
    new Request(`${ORIGIN}${path}`, { ...init, headers: { ...init.headers, ...(id ? { "x-test-user": id } : {}) } });

  function make(db: Pool, over: Partial<Parameters<typeof createGuard>[0]> = {}) {
    return createGuard({
      policy,
      authenticate: async (request) => {
        const id = request.headers.get("x-test-user");
        return id && !disabled.has(id) ? { id } : null;
      },
      accountActive: async (id) => !disabled.has(id),
      rolesOf: async (id) => (id.startsWith("admin") ? ["admin"] : []),
      profileComplete: async (id) => id !== "no-profile",
      ...postgresStores(db),
      onDecision: (event) => void events.push(event),
      onError: (error, context) => void errors.push(`${context}: ${(error as Error).message}`),
      now: () => now,
      ...(over as object),
    });
  }
  const approve = (userId: string) =>
    stores.activation.change({ userId, to: "approved", actorId: "system", reason: null, now });
  const reasonOf = async (who: Parameters<Guard["check"]>[0], action: Parameters<typeof guard.check>[1]) => {
    const d = await guard.check(who, action);
    return d.allowed ? "allowed" : d.reason;
  };

  beforeAll(async () => {
    database = await testDatabase();
    pool = database.pool();
    // Two servers that start together.
    expect((await Promise.all([migrate(pool), migrate(pool)])).flat()).toEqual([1]);
    stores = postgresStores(pool);
  });
  afterAll(() => database?.drop());
  beforeEach(async () => {
    await pool.query(
      "TRUNCATE access_control_activations, access_control_history, access_control_usage, access_control_limits",
    );
    now = new Date("2031-05-20T12:00:00Z");
    events.length = errors.length = 0;
    disabled.clear();
    guard = make(pool);
    await approve("ann");
  });

  describe("decisions", () => {
    it("gives every reason, from real data", async () => {
      const step = (userId: string, to: "rejected" | "suspended" | "revoked") =>
        stores.activation.change({ userId, to, actorId: "admin", reason: null, now });
      await stores.activation.request({ userId: "pending", message: null, now });
      await step("rejected", "rejected");
      for (const id of ["revoked", "suspended", "no-profile"]) await approve(id);
      await step("revoked", "revoked");
      await step("suspended", "suspended");
      const expected: Record<DenialReason, [string | null, Parameters<typeof guard.check>[1]]> = {
        anonymous: [null, "report.read"],
        account_suspended: ["suspended", "report.read"],
        activation_required: ["new", "report.read"],
        activation_pending: ["pending", "report.read"],
        activation_rejected: ["rejected", "report.read"],
        activation_revoked: ["revoked", "report.read"],
        permission_missing: ["ann", "people.manage"],
        profile_incomplete: ["no-profile", "invoice.send"],
        quota_exhausted: ["ann", "video.render"],
        unavailable: ["ann", "nothing" as never],
      };
      await guard.reserve(as("ann"), "video.render");
      const status: Record<string, number> = { anonymous: 401, quota_exhausted: 429, unavailable: 503 };
      for (const [reason, [id, action]] of Object.entries(expected)) {
        expect(await reasonOf(as(id), action)).toBe(reason);
        // A direct call gets the same answer over HTTP.
        const quotas = policy.actions.get(action)?.quotas?.length;
        const error = await (quotas ? guard.run(as(id), action, async () => 1) : guard.require(as(id), action)).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(AccessDeniedError);
        const response = accessErrorResponse(error)!;
        expect(response.status).toBe(status[reason] ?? 403);
        expect(await response.json()).toMatchObject({ error: "access_denied", reason });
      }
      expect(await reasonOf(as("ann"), "report.read")).toBe("allowed");
      expect(await guard.require(as("ann"), "invoice.send")).toEqual({ userId: "ann" });
    });

    it("refuses when a check fails, but keeps public pages open", async () => {
      const down = () => Promise.reject(new Error("connection refused"));
      guard = make({ query: down, connect: down } as never, { authenticate: down });
      expect(await reasonOf(as("ann"), "report.read")).toBe("unavailable");
      expect(await guard.reserve(as("ann"), "report.run")).toMatchObject({ allowed: false, reason: "unavailable" });
      expect(await reasonOf(as(null), "page.read")).toBe("allowed");
      expect((await guard.overview(as("ann"))).actions["report.read"]).toMatchObject({ reason: "unavailable" });
      expect(errors.length).toBeGreaterThan(0);
      // Only the database of the rules is down.
      guard = make({ query: down, connect: down } as never);
      expect(await guard.reserve(as("ann"), "report.run")).toMatchObject({ allowed: false, reason: "unavailable" });
    });

    it("checks again for background work", async () => {
      const worker = trustedUser("ann");
      expect(await reasonOf(worker, "report.read")).toBe("allowed");
      disabled.add("ann");
      expect(await reasonOf(worker, "report.read")).toBe("anonymous");
      disabled.clear();
      await stores.activation.change({ userId: "ann", to: "suspended", actorId: "admin", reason: null, now });
      expect(await reasonOf(worker, "report.read")).toBe("account_suspended");
      expect(await reasonOf({ id: "ann" } as never, "report.read")).toBe("unavailable");
      expect(events.map((e) => e.source)).toEqual(["worker", "worker", "worker", "worker"]);
    });

    it("reports each decision once, and a failing audit hook changes nothing", async () => {
      await guard.require(as("ann"), "report.read");
      await guard.run(as("ann"), "report.run", async () => 1);
      expect(events).toEqual([
        { at: now, action: "report.read", userId: "ann", allowed: true, source: "request" },
        { at: now, action: "report.run", userId: "ann", allowed: true, source: "request" },
      ]);
      guard = make(pool, { onDecision: () => Promise.reject(new Error("audit down")) });
      expect(await reasonOf(as("ann"), "report.read")).toBe("allowed");
      expect(errors).toEqual(["onDecision failed: audit down"]);
    });

    it("does not start without the parts that the rules need, or let an action skip its quotas", async () => {
      expect(() => make(pool, { rolesOf: undefined })).toThrow(/rolesOf/);
      expect(() => make(pool, { profileComplete: undefined })).toThrow(/profileComplete/);
      expect(() => make(pool, { quota: undefined })).toThrow(/quota store/);
      await expect(guard.require(as("ann"), "report.run")).rejects.toThrow(/use reserve or run/);
      await expect(guard.reserve(as("ann"), "report.read")).rejects.toThrow(/use require/);
    });
  });

  describe("quotas", () => {
    const used = async (quota: string) =>
      Number(
        (await pool.query("SELECT COALESCE(SUM(amount), 0) AS n FROM access_control_usage WHERE quota = $1", [quota]))
          .rows[0].n,
      );

    it("lets exactly one of twenty parallel requests take the last unit, across two servers", async () => {
      const other = make(database.pool());
      for (const n of [1, 2]) await guard.run(as("ann"), "report.run", async () => n);
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => (i % 2 ? guard : other).reserve(as("ann"), "report.run")),
      );
      expect(results.filter((r) => r.allowed)).toHaveLength(1);
      for (const r of results) if (!r.allowed) expect(r.reason).toBe("quota_exhausted");
      expect(await used("runs")).toBe(3);
      expect(errors).toEqual([]);
    });

    it("keeps a shared limit when different people ask at once", async () => {
      const people = Array.from({ length: 12 }, (_, i) => `p${i}`);
      for (const id of people) await approve(id);
      const results = await Promise.all(
        people.map((id) => guard.reserve(as(id), "report.run", { amounts: { money: 250 } })),
      );
      expect(results.filter((r) => r.allowed)).toHaveLength(4);
      expect(await used("money")).toBe(1000);
      // Refused for the shared limit: the person's own count was not touched.
      expect(await used("runs")).toBe(4);
    });

    it("holds the limit even when the database default is a stricter isolation level", async () => {
      const strict = make(database.pool({ options: "-c default_transaction_isolation=serializable" }));
      const results = await Promise.all(Array.from({ length: 10 }, () => strict.reserve(as("ann"), "report.run")));
      expect(results.filter((r) => r.allowed)).toHaveLength(3);
      expect(errors).toEqual([]);
    });

    it("settles with the real amount, and gives back what never started", async () => {
      const first = await guard.reserve(as("ann"), "report.run", { amounts: { money: 900 } });
      if (!first.allowed) throw new Error("refused");
      expect(await guard.reserve(as("ann"), "report.run", { amounts: { money: 200 } })).toMatchObject({
        reason: "quota_exhausted",
      });
      expect(await first.reservation.settle({ money: 300 })).toBe(true);
      expect(await first.reservation.settle({ money: 0 })).toBe(false);
      expect(await first.reservation.release()).toBe(false);
      const second = await guard.reserve(as("ann"), "report.run", { amounts: { money: 700 } });
      if (!second.allowed) throw new Error("refused");
      expect(await second.reservation.release()).toBe(true);
      expect([await used("money"), await used("runs")]).toEqual([300, 1]);
    });

    it("keeps the units of work that failed, unless the work gave them back", async () => {
      const fail = () => Promise.reject(new Error("provider failed"));
      await expect(guard.run(as("ann"), "report.run", fail)).rejects.toThrow("provider failed");
      expect(await used("runs")).toBe(1);
      await expect(
        guard.run(as("ann"), "report.run", async (r) => {
          await r.release();
          return fail();
        }),
      ).rejects.toThrow("provider failed");
      expect(await used("runs")).toBe(1);
      expect((await pool.query("SELECT DISTINCT state FROM access_control_usage")).rows).toEqual([{ state: "used" }]);
    });

    it("accepts a retry of open work once, and refuses a known id for anything else", async () => {
      const options = { id: "job-1", amounts: { money: 10 } };
      expect((await guard.reserve(trustedUser("ann"), "report.run", options)).allowed).toBe(true);
      expect((await guard.reserve(trustedUser("ann"), "report.run", options)).allowed).toBe(true);
      expect([await used("runs"), await used("money")]).toEqual([1, 10]);
      await approve("bob");
      expect(await guard.reserve(trustedUser("bob"), "report.run", options)).toMatchObject({ reason: "unavailable" });
      expect(await guard.reserve(trustedUser("ann"), "report.run", { id: "job-1" })).toMatchObject({
        reason: "unavailable",
      });
      await guard.settle("job-1");
      expect(await guard.reserve(trustedUser("ann"), "report.run", options)).toMatchObject({ reason: "unavailable" });
    });

    it("starts again in a new period, and says when", async () => {
      for (const n of [1, 2, 3]) await guard.run(as("ann"), "report.run", async () => n);
      expect(await guard.check(as("ann"), "report.run")).toMatchObject({
        quota: { name: "runs", used: 3, limit: 3, resetsAt: new Date("2031-05-21T00:00:00Z") },
      });
      now = new Date("2031-05-21T00:00:00Z");
      expect(await reasonOf(as("ann"), "report.run")).toBe("allowed");
    });

    it("counts running work until it ends or is stale", async () => {
      const first = await guard.reserve(as("ann"), "video.render", { id: "r1" });
      expect(first.allowed).toBe(true);
      expect((await guard.reserve(as("ann"), "video.render")).allowed).toBe(false);
      await guard.settle("r1");
      expect((await guard.reserve(as("ann"), "video.render")).allowed).toBe(true);
      now = new Date(now.getTime() + 61 * 60_000);
      expect((await guard.reserve(as("ann"), "video.render")).allowed).toBe(true);
    });

    it("counts stored bytes for ever, until they are deleted", async () => {
      await guard.run(as("ann"), "file.store", async () => 1, { id: "file-1", amounts: { bytes: 80 } });
      now = new Date("2035-01-01T00:00:00Z");
      const more = () => guard.reserve(as("ann"), "file.store", { amounts: { bytes: 30 } });
      expect((await more()).allowed).toBe(false);
      expect(await guard.refund("file-1")).toBe(true);
      expect((await more()).allowed).toBe(true);
    });

    it("counts what an app already held, once and also over the limit", async () => {
      const row = (id: string, amount: number) => ({ id, quota: "bytes", subject: "user:ann", amount, at: now });
      expect(await recordUsage(pool, [row("old-1", 90), row("old-2", 90)])).toBe(2);
      expect(await recordUsage(pool, [row("old-1", 5), row("old-3", 1)])).toBe(1);
      expect(await recordUsage(pool, [])).toBe(0);
      expect(await guard.check(as("ann"), "file.store")).toMatchObject({ quota: { used: 181, limit: 100 } });
    });

    it("limits guests together, without telling them how much the app uses", async () => {
      await guard.run(as(null), "demo.run", async () => 1, { amounts: { money: 1000 } });
      const denied = await guard.check(as(null), "demo.run");
      expect(denied).toEqual({
        allowed: false,
        userId: null,
        reason: "quota_exhausted",
        quota: { name: "money", resetsAt: new Date("2031-06-01T00:00:00Z") },
      });
    });

    it("refuses amounts that are not whole numbers, or for another quota", async () => {
      for (const money of [-5, 0.5, NaN, Infinity])
        await expect(guard.reserve(as("ann"), "report.run", { amounts: { money } })).rejects.toThrow(/whole number/);
      expect(await guard.reserve(as("ann"), "report.run", { amounts: { bytes: 1 } })).toMatchObject({
        reason: "unavailable",
      });
      expect(await used("runs")).toBe(0);
    });
  });

  describe("administration over HTTP", () => {
    let handle: (request: Request) => Promise<Response>;
    const asked = vi.fn();
    const changed = vi.fn();
    const post = (id: string | null, path: string, body: unknown, headers: Record<string, string> = {}) =>
      handle(
        as(
          id,
          {
            method: "POST",
            body: JSON.stringify(body),
            headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
          },
          `/api/access${path}`,
        ),
      );
    const get = (id: string | null, path: string) => handle(as(id, {}, `/api/access${path}`));

    beforeEach(() => {
      asked.mockReset();
      changed.mockReset();
      const admin = createAccessAdmin({
        guard,
        policy,
        ...stores,
        manage: "people.manage",
        onChange: changed,
        now: () => now,
      });
      handle = createAccessHandler({
        origin: ORIGIN,
        guard,
        policy,
        activation: stores.activation,
        admin,
        describeUsers: async (ids) => Object.fromEntries(ids.map((id) => [id, `${id}@mail.example`])),
        onRequest: asked,
        onError: (error) => void errors.push(String(error)),
        now: () => now,
      });
    });

    it("goes from a request to approval to use", async () => {
      expect(await (await get("bob", "/me")).json()).toMatchObject({
        signedIn: true,
        status: "none",
        actions: { "report.read": { allowed: false, reason: "activation_required" }, "page.read": { allowed: true } },
      });
      expect(await (await post("bob", "/request", { message: " For my thesis " })).json()).toEqual({
        status: "pending",
      });
      // Asking again does nothing, also for the administrators' inbox.
      expect(await (await post("bob", "/request", {})).json()).toEqual({ status: "pending" });
      expect(asked).toHaveBeenCalledTimes(1);

      const { people } = (await (await get("admin", "/admin/people?status=pending")).json()) as { people: unknown[] };
      expect(people).toMatchObject([{ userId: "bob", name: "bob@mail.example", message: "For my thesis" }]);
      const step = { userId: "bob", to: "approved", expected: "pending" };
      expect((await post("admin", "/admin/status", step)).status).toBe(200);
      expect(changed).toHaveBeenCalledWith(expect.objectContaining({ from: "pending", to: "approved" }));
      expect(await reasonOf(as("bob"), "report.read")).toBe("allowed");
      const history = (await (await get("admin", "/admin/history?userId=bob")).json()) as { history: unknown[] };
      expect(history.history).toMatchObject([
        { from: "none", to: "pending", actorId: "bob", actorName: "bob@mail.example" },
        { from: "pending", to: "approved", actorId: "admin", actorName: "admin@mail.example" },
      ]);
    });

    it("refuses everybody who is not an administrator, on every route", async () => {
      const calls = (id: string | null) => [
        get(id, "/admin/people"),
        get(id, "/admin/history?userId=ann"),
        get(id, "/admin/usage?userId=ann"),
        post(id, "/admin/status", { userId: "ann", to: "suspended" }),
        post(id, "/admin/limit", { userId: "ann", quota: "runs", limit: 9 }),
      ];
      for (const r of await Promise.all(calls("ann"))) expect(r.status).toBe(403);
      for (const r of await Promise.all(calls(null))) expect(r.status).toBe(401);
      await stores.activation.change({ userId: "admin", to: "suspended", actorId: "admin2", reason: null, now });
      for (const r of await Promise.all(calls("admin"))) expect(r.status).toBe(403);
      expect((await stores.activation.get("ann"))?.status).toBe("approved");
    });

    it("lets nobody approve themselves", async () => {
      expect((await post("bob", "/admin/status", { userId: "bob", to: "approved" })).status).toBe(403);
      const own = await post("admin", "/admin/status", { userId: "admin", to: "approved" });
      expect([own.status, await own.json()]).toEqual([409, { error: "own_account" }]);
    });

    it("lets one of two administrators win, and tells the other", async () => {
      await post("bob", "/request", {});
      const answers = await Promise.all([
        post("admin", "/admin/status", { userId: "bob", to: "approved", expected: "pending" }),
        post("admin2", "/admin/status", { userId: "bob", to: "rejected", expected: "pending" }),
      ]);
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await stores.activation.history("bob")).toHaveLength(2);
    });

    it("refuses changes from other sites and malformed ones", async () => {
      const step = { userId: "ann", to: "suspended" };
      const bad = [{ origin: "https://evil.example" }, { origin: "null" }, { "content-type": "text/plain" }] as Record<
        string,
        string
      >[];
      for (const headers of bad) expect((await post("admin", "/admin/status", step, headers)).status).toBe(403);
      const noOrigin = as(
        "admin",
        { method: "POST", body: JSON.stringify(step), headers: { "content-type": "application/json" } },
        "/api/access/admin/status",
      );
      expect((await handle(noOrigin)).status).toBe(403);
      for (const body of [[], null, { userId: "ann" }, { userId: 1, to: "approved" }, { userId: "ann", to: "owner" }])
        expect((await post("admin", "/admin/status", body)).status).toBe(400);
      expect((await post("bob", "/request", { message: "x".repeat(20_000) })).status).toBe(400);
      expect((await post("admin", "/admin/status", { userId: "ann", to: "pending" })).status).toBe(409);
      expect((await post(null, "/request", {})).status).toBe(401);
      expect((await get("ann", "/nothing")).status).toBe(404);
      expect((await stores.activation.get("ann"))?.status).toBe("approved");
    });

    it("sets a limit for one person or the app, and puts it back", async () => {
      const limit = (userId: string | null, quota: string, value: unknown) =>
        post("admin", "/admin/limit", { userId, quota, limit: value }).then((r) => r.status);
      expect(await limit("ann", "runs", 0)).toBe(200);
      expect(await reasonOf(as("ann"), "report.run")).toBe("quota_exhausted");
      expect(await limit("ann", "runs", null)).toBe(200);
      expect(await reasonOf(as("ann"), "report.run")).toBe("allowed");
      expect(await limit(null, "money", 0)).toBe(200);
      expect(await reasonOf(as("ann"), "report.run")).toBe("quota_exhausted");
      expect(await Promise.all([limit(null, "runs", 1), limit("ann", "money", 1), limit("ann", "runs", -1)])).toEqual([
        400, 400, 400,
      ]);
    });

    it("shows a person only their own use, and never that of the whole app", async () => {
      await guard.run(as("ann"), "report.run", async () => 1);
      const own = (await (await get("ann", "/usage")).json()) as { quotas: { name: string }[] };
      expect(own.quotas).toEqual([
        { name: "runs", period: "day", used: 1, limit: 3, resetsAt: "2031-05-21T00:00:00.000Z" },
        { name: "active", period: "active", used: 0, limit: 1 },
        { name: "bytes", period: "total", used: 0, limit: 100 },
      ]);
      expect((await get("ann", "/usage?userId=bob")).status).toBe(200);
      expect(await guard.usage(as("bob"))).toContainEqual(expect.objectContaining({ name: "runs", used: 0 }));
      expect((await get(null, "/usage")).status).toBe(401);
      expect(await guard.usage(as(null))).toEqual([]);

      await post("admin", "/admin/limit", { userId: "ann", quota: "runs", limit: 9 });
      expect(await (await get("admin", "/admin/usage?userId=ann")).json()).toMatchObject({
        quotas: [{ name: "runs", used: 1, limit: 9 }, {}, {}],
      });
      expect((await get("admin", "/admin/usage")).status).toBe(400);
    });

    it("does not ask the app for the name of the system", async () => {
      expect(await (await get("admin", "/admin/history?userId=ann")).json()).toMatchObject({
        history: [{ actorId: "system", actorName: null }],
      });
    });

    it("must be guarded by an action with a permission", () => {
      for (const manage of ["page.read", "report.read"] as const)
        expect(() => createAccessAdmin({ guard, policy, ...stores, manage })).toThrow(/permission/);
    });
  });

  describe("personal data", () => {
    it("exports and erases one person, and nobody else", async () => {
      await approve("bob");
      await stores.activation.change({ userId: "bob", to: "suspended", actorId: "ann", reason: "test", now });
      for (const id of ["ann", "bob"]) await guard.run(as("ann"), "report.run", async () => id);
      const data = await exportPerson(pool, "ann");
      expect([data.activation?.length, data.history?.length, data.usage?.length]).toEqual([1, 1, 2]);
      await erasePerson(pool, "ann");
      expect(Object.values(await exportPerson(pool, "ann")).flat()).toEqual([]);
      expect(await reasonOf(as("ann"), "report.read")).toBe("activation_required");
      expect((await stores.activation.history("bob")).map((h) => h.actorId)).toEqual(["system", "erased"]);
      // The shared budget still knows what was spent.
      expect(await guard.reserve(as("bob"), "report.run")).toMatchObject({ reason: "account_suspended" });
      expect((await pool.query("SELECT 1 FROM access_control_usage WHERE quota = 'money'")).rowCount).toBe(2);
    });

    it("deletes old counts, but not stored bytes", async () => {
      await guard.run(as("ann"), "report.run", async () => 1);
      await guard.run(as("ann"), "file.store", async () => 1);
      expect(await purgeUsage(pool, ["runs", "money"], new Date("2031-06-30T00:00:00Z"))).toBe(0);
      expect(await purgeUsage(pool, ["runs", "money"], new Date("2031-07-01T00:00:00Z"))).toBe(2);
      expect((await pool.query("SELECT quota FROM access_control_usage")).rows).toEqual([{ quota: "bytes" }]);
    });
  });
});
