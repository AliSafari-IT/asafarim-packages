/** Every state a person can be in, asked from the routes directly: no page and no React in between. */
import { randomBytes } from "node:crypto";

import { migrate as migrateAccess } from "@asafarim/access-control/postgres";
import { createAdmin } from "@asafarim/app-auth/admin";
import { createGrants } from "@asafarim/app-auth/grants";
import { migrate as migrateAuth } from "@asafarim/app-auth/migrations";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (process.env.CI && !ADMIN_URL) throw new Error("TEST_DATABASE_URL is required in CI");
const ORIGIN = "http://localhost:3000";

describe.skipIf(!ADMIN_URL)("an app with accounts, approval and quotas", () => {
  const name = `next_access_test_${randomBytes(4).toString("hex")}`;
  const server = new pg.Client({ connectionString: ADMIN_URL });
  let pool: pg.Pool;
  let routes: Record<"auth" | "access" | "reports", (request: Request) => Promise<Response>>;
  let boss: string;

  const send = (route: keyof typeof routes, path: string, cookie: string, body?: unknown) =>
    routes[route](
      new Request(`${ORIGIN}/api/${path}`, {
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
      }),
    );
  const run = async (cookie: string) => {
    const response = await send("reports", "reports", cookie, {});
    const body = (await response.json()) as { reason?: string };
    return [response.status, body.reason];
  };
  const me = async (cookie: string) => (await send("access", "access/me", cookie)).json();
  const idOf = async (email: string) =>
    (await pool.query<{ id: string }>("SELECT id FROM app_auth_users WHERE email = $1", [email])).rows[0]!.id;
  const decide = async (email: string, to: string) =>
    (await send("access", "access/admin/status", boss, { userId: await idOf(email), to })).status;

  /** Registers with a code, as a browser does. Returns the cookie. */
  async function register(email: string) {
    const jar = new Map<string, string>();
    const keep = (response: Response) => {
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(";");
        const at = pair!.indexOf("=");
        jar.set(pair!.slice(0, at), pair!.slice(at + 1));
      }
      return response;
    };
    const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const post = async (path: string, body: unknown) => keep(await send("auth", `auth/${path}`, cookie(), body));
      expect((await post("email/start", { email, intent: "register" })).status).toBe(202);
      const code = () =>
        log.mock.calls
          .flat()
          .join("\n")
          .match(new RegExp(`code for ${email}: (\\d{6})`))?.[1];
      await vi.waitFor(() => expect(code()).toBeDefined());
      expect((await post("email/verify", { code: code() })).status).toBe(200);
    } finally {
      log.mockRestore();
    }
    return cookie();
  }

  beforeAll(async () => {
    await server.connect();
    await server.query(`CREATE DATABASE ${name}`);
    const url = new URL(ADMIN_URL!);
    url.pathname = `/${name}`;
    vi.stubEnv("DATABASE_URL", url.toString());
    vi.stubEnv("APP_AUTH_SECRET", "test-secret-".repeat(4));
    vi.stubEnv("APP_ORIGIN", ORIGIN);
    pool = (await import("../lib/auth")).getPool();
    pool.on("error", () => undefined);
    await migrateAuth(pool);
    await migrateAccess(pool);
    routes = {
      auth: (await import("../app/api/auth/[...auth]/route")).POST,
      access: (await import("../app/api/access/[...path]/route")).POST,
      reports: (await import("../app/api/reports/route")).POST,
    };
    boss = await register("boss@mail.example");
    const grants = createGrants({ db: pool, roles: ["admin"] });
    await grants.grant({ email: "boss@mail.example", role: "admin", by: "test" });
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await new Promise((r) => setTimeout(r, 50)); // audit rows that nobody waits for
    await pool?.end();
    if (!ADMIN_URL) return;
    await server.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await server.end();
  });

  it("goes from signed out to approved, used up, and suspended", async () => {
    const email = "ann@mail.example";
    expect(await run("")).toEqual([401, "anonymous"]);

    const ann = await register(email);
    expect(await run(ann)).toEqual([403, "activation_required"]);

    await send("access", "access/request", ann, { message: "For my thesis" });
    expect(await run(ann)).toEqual([403, "activation_pending"]);
    const people = await (await send("access", "access/admin/people?status=pending", boss)).json();
    expect(people).toMatchObject({ people: [{ userId: await idOf(email), name: email, message: "For my thesis" }] });

    expect(await decide(email, "approved")).toBe(200);
    // Four at once: the limit of three holds, also without the page that hides the button.
    const answers = await Promise.all([run(ann), run(ann), run(ann), run(ann)]);
    expect(answers.map(([status]) => status).sort()).toEqual([200, 200, 200, 429]);
    expect(await run(ann)).toEqual([429, "quota_exhausted"]);
    expect(await me(ann)).toMatchObject({ actions: { "report.run": { allowed: false, reason: "quota_exhausted" } } });
    expect(await (await send("access", "access/usage", ann)).json()).toMatchObject({
      quotas: [{ name: "reports", used: 3, limit: 3 }],
    });

    expect(await decide(email, "suspended")).toBe(200);
    expect(await run(ann)).toEqual([403, "account_suspended"]);
  });

  it("refuses a request that was turned down", async () => {
    const bob = await register("bob@mail.example");
    await send("access", "access/request", bob, {});
    expect(await decide("bob@mail.example", "rejected")).toBe(200);
    expect(await run(bob)).toEqual([403, "activation_rejected"]);
  });

  it("keeps administration to people with the role", async () => {
    const eve = await register("eve@mail.example");
    const id = await idOf("eve@mail.example");
    for (const [path, body] of [
      ["access/admin/people", undefined],
      [`access/admin/usage?userId=${id}`, undefined],
      ["access/admin/status", { userId: id, to: "approved" }],
      ["access/admin/limit", { userId: id, quota: "reports", limit: 100 }],
    ] as const)
      expect((await send("access", path, eve, body)).status).toBe(403);
    // The role opens the administration, not the action: that still needs approval.
    expect(await run(boss)).toEqual([403, "activation_required"]);
  });

  it("closes both doors when the account is disabled or deleted", async () => {
    const dan = await register("dan@mail.example");
    const id = await idOf("dan@mail.example");
    await send("access", "access/request", dan, {});
    const close = await send("auth", "auth/account/close", dan, { confirm: "dan@mail.example" });
    expect(close.status).toBe(200);
    expect(await run(dan)).toEqual([401, "anonymous"]);
    const left = await pool.query("SELECT 1 FROM access_control_activations WHERE user_id = $1", [id]);
    expect(left.rowCount).toBe(0);

    const kim = await register("kim@mail.example");
    expect(await decide("kim@mail.example", "approved")).toBe(200);
    await createAdmin(pool).setDisabled(await idOf("kim@mail.example"), true);
    expect(await run(kim)).toEqual([401, "anonymous"]);
  });
});
