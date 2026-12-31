/**
 * Installs the packed packages the way an app does, outside this repository, and uses them:
 * - each example app: migrates twice, builds, starts, and goes through its pages in a browser;
 * - an upgrade of app-auth: an account and a session from an older version still work after the migration.
 * Needs TEST_DATABASE_URL (it makes its own databases and drops them), `pnpm build`, and Chromium for Playwright.
 */
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import pg from "pg";

/** app-auth 0.7.0, the last version before the account area. */
const OLD = "8c9ac02";
const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (!ADMIN_URL) throw new Error("TEST_DATABASE_URL is required");

const root = resolve(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "check-install-"));
const databases = [];
const servers = [];

async function run(cmd, args, cwd, env = {}) {
  try {
    const { stdout } = await promisify(execFile)(cmd, args, {
      cwd,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...env },
      maxBuffer: 1 << 26,
    });
    return stdout;
  } catch (error) {
    throw new Error(`${cmd} ${args.join(" ")} failed\n${error.stdout ?? ""}\n${error.stderr ?? error.message}`);
  }
}

async function admin(sql) {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
async function database() {
  const name = `check_install_${randomBytes(4).toString("hex")}`;
  await admin(`CREATE DATABASE ${name}`);
  databases.push(name);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

async function pack(from, out) {
  mkdirSync(out, { recursive: true });
  await run("pnpm", ["pack", "--pack-destination", out], from);
  return `file:${join(out, readdirSync(out)[0])}`;
}
const install = (cwd, ...args) =>
  run("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error", ...args], cwd);

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer().on("error", fail);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

/** Starts the built app, runs one file of browser tests against it, and stops it. */
async function browse(cwd, spec, databaseUrl, env = {}) {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  const log = join(work, `${spec}.log`);
  const out = openSync(log, "w");
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    cwd,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      APP_ORIGIN: url,
      APP_AUTH_SECRET: randomBytes(32).toString("hex"),
      ...env,
    },
    stdio: ["ignore", out, out],
  });
  closeSync(out);
  servers.push(server);
  try {
    for (let i = 0; ; i++) {
      if (server.exitCode !== null || i > 150) throw new Error(`${spec}: no server\n${readFileSync(log, "utf8")}`);
      if (
        await fetch(`${url}/login`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      await new Promise((r) => setTimeout(r, 200));
    }
    console.log(
      await run("pnpm", ["exec", "playwright", "test", `${spec}.spec.ts`], root, {
        E2E_URL: url,
        E2E_NAME: spec,
        E2E_LOG: log,
        E2E_DATABASE_URL: databaseUrl,
      }),
    );
  } finally {
    server.kill();
  }
}

async function example(name, tarballs, specs) {
  const cwd = join(work, name);
  cpSync(join(root, "examples", name), cwd, {
    recursive: true,
    filter: (path) => !/[\\/](node_modules|\.next|test)$/.test(path),
  });
  const file = join(cwd, "package.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  const versions = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).devDependencies;
  for (const dependency of Object.keys(manifest.dependencies))
    if (tarballs[dependency]) manifest.dependencies[dependency] = tarballs[dependency];
  manifest.devDependencies = Object.fromEntries(
    ["typescript", "@types/node", "@types/pg", "@types/react", "@types/react-dom"].map((d) => [d, versions[d]]),
  );
  writeFileSync(file, JSON.stringify(manifest));
  await install(cwd);
  await run("npm", ["run", "build"], cwd, { DATABASE_URL: "" });
  await Promise.all(
    specs.map(async ({ spec, env }) => {
      const url = await database();
      const migrate = () => run("npm", ["run", "--silent", "migrate"], cwd, { DATABASE_URL: url });
      const [first, second] = [await migrate(), await migrate()];
      if (!/\d/.test(first) || /\d/.test(second)) throw new Error(`${name}: migrations\n${first}\n${second}`);
      await browse(cwd, spec, url, env);
    }),
  );
  console.log(`${name}: installed, migrated twice, built and used`);
}

async function upgrade(tarball) {
  // The old version comes from the history: it was never on npm.
  const old = join(work, "old");
  await run("git", ["worktree", "add", "--detach", old, OLD], root);
  const cwd = join(work, "upgrade");
  mkdirSync(cwd);
  await run("pnpm", ["install", "--frozen-lockfile", "--prefer-offline", "--filter", "@asafarim/app-auth..."], old);
  await run("pnpm", ["--filter", "@asafarim/app-auth", "build"], old);
  const before = await pack(join(old, "packages/app-auth"), join(work, "old-pack"));
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "upgrade", private: true, type: "module" }));
  writeFileSync(join(cwd, "step.mjs"), UPGRADE);
  const env = { DATABASE_URL: await database() };
  await install(cwd, before, "pg");
  const session = await run("node", ["step.mjs", "before"], cwd, env);
  await install(cwd, tarball);
  await run("node", ["step.mjs", "after"], cwd, { ...env, COOKIE: session });
  // And back: the older version runs on the newer tables.
  await install(cwd, before);
  await run("node", ["step.mjs", "back"], cwd, { ...env, COOKIE: session });
  console.log("upgrade and back: the account, its session and its role are still there");
}

const UPGRADE = `
import assert from "node:assert/strict";
import { createGrants } from "@asafarim/app-auth/grants";
import { migrate } from "@asafarim/app-auth/migrations";
import { createAppAuth } from "@asafarim/app-auth/server";
import pg from "pg";

const origin = "https://app.example";
const email = "ada@mail.example";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const mail = [];
const work = [];
const auth = createAppAuth({
  origin, appName: "App", db: pool, secret: "test-secret-".repeat(4),
  mailer: { send: async (m) => void mail.push(m) },
  defer: (w) => void work.push(w),
});
const grants = createGrants({ db: pool, roles: ["editor"] });
const call = (path, cookie, body) => auth.handle(new Request(origin + "/api/auth" + path, {
  headers: { origin, cookie, "content-type": "application/json" },
  ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
}));
const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const applied = await migrate(pool);
if (process.argv[2] === "before") {
  const started = await call("/email/start", "", { email, intent: "register" });
  await Promise.all(work);
  const verified = await call("/email/verify", cookies(started), { code: mail[0].code });
  assert.equal(verified.status, 200);
  assert.equal((await grants.grant({ email, role: "editor", by: "test" })).ok, true);
  process.stdout.write(cookies(verified));
} else {
  assert.equal(applied.length > 0, process.argv[2] === "after", "migrations: " + applied);
  assert.deepEqual(await migrate(pool), []);
  const cookie = process.env.COOKIE;
  const user = await auth.userFromRequest(new Request(origin, { headers: { cookie } }));
  assert.equal(user.email, email);
  assert.deepEqual(await grants.rolesOf(user.id), ["editor"]);
  assert.equal((await call("/passkeys", cookie)).status, 200);
  if (process.argv[2] === "after") {
  const { sessions } = await (await call("/sessions", cookie)).json();
    assert.deepEqual(sessions.map((s) => s.current), [true]);
  }
}
await new Promise((r) => setTimeout(r, 100)); // audit rows that nobody waits for
await pool.end();
`;

try {
  const tarballs = Object.fromEntries(
    await Promise.all(
      readdirSync(join(root, "packages")).map(async (dir) => [
        `@asafarim/${dir}`,
        await pack(join(root, "packages", dir), join(work, "pack", dir)),
      ]),
    ),
  );
  const results = await Promise.allSettled([
    example("next-account", tarballs, [
      { spec: "next-account" },
      { spec: "next-passkey-only", env: { PASSKEY_ONLY: "1" } },
    ]),
    example("next-access", tarballs, [{ spec: "next-access" }]),
    upgrade(tarballs["@asafarim/app-auth"]),
  ]);
  for (const result of results)
    if (result.status === "rejected") {
      console.error(result.reason);
      process.exitCode = 1;
    }
} finally {
  for (const server of servers) server.kill();
  await run("git", ["worktree", "remove", "--force", join(work, "old")], root).catch(() => undefined);
  for (const name of databases) await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(console.error);
  rmSync(work, { recursive: true, force: true });
}
