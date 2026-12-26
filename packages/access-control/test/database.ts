import { randomBytes } from "node:crypto";

import pg from "pg";

/** An administrator URL of a real PostgreSQL. Each test file makes its own database and drops it. */
export const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (process.env.CI && !ADMIN_URL) throw new Error("TEST_DATABASE_URL is required in CI");

export async function testDatabase() {
  const name = `access_control_test_${randomBytes(4).toString("hex")}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(ADMIN_URL!);
  url.pathname = `/${name}`;
  const pools: pg.Pool[] = [];
  return {
    pool(options: pg.PoolConfig = {}) {
      const pool = new pg.Pool({ connectionString: url.toString(), max: 5, ...options });
      pool.on("error", () => undefined);
      pools.push(pool);
      return pool;
    },
    async drop() {
      await Promise.all(pools.map((pool) => pool.end()));
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
