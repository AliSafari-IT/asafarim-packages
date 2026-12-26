/**
 * `@asafarim/access-control/postgres`: the stores in the app's own PostgreSQL, and their tables.
 *
 *   await migrate(pool);                       // from the app's migrator, before the app starts
 *   const { activation, quota } = postgresStores(pool);
 *
 * Works with a `pg.Pool`; `pg` itself is not a dependency.
 */
import { AccessConfigError, type ActivationStatus } from "./policy.ts";
import {
  type Activation,
  type ActivationChange,
  type ActivationStore,
  type QuotaClaim,
  type QuotaStore,
  type QuotaUsage,
  canChange,
  periodOf,
  userSubject,
} from "./stores.ts";

export interface Queryable {
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>;
}

/** The part of `pg.Pool` this package uses. */
export interface Pool extends Queryable {
  connect(): Promise<Queryable & { release(): void }>;
}

/** Arbitrary, fixed: the advisory lock key of these migrations. */
const LOCK_KEY = 7_140_120_502;

export const MIGRATIONS: readonly { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: "activations, history, usage, limits",
    sql: `
-- No row: this person never asked. user_id is the id of the app's own account, whatever its type.
CREATE TABLE access_control_activations (
  user_id      text PRIMARY KEY CHECK (length(user_id) BETWEEN 1 AND 200),
  status       text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'suspended', 'revoked')),
  message      text CHECK (length(message) <= 1000),
  reason       text CHECK (length(reason) <= 1000),
  requested_at timestamptz,
  updated_at   timestamptz NOT NULL
);
CREATE INDEX access_control_activations_status ON access_control_activations (status, updated_at);

CREATE TABLE access_control_history (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL,
  from_status text NOT NULL,
  to_status   text NOT NULL,
  actor_id    text NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 200),
  reason      text,
  at          timestamptz NOT NULL
);
CREATE INDEX access_control_history_user ON access_control_history (user_id, id);

-- One row per piece of work and quota. 'held': reserved, not finished yet.
CREATE TABLE access_control_usage (
  id         text NOT NULL CHECK (length(id) BETWEEN 1 AND 200),
  quota      text NOT NULL,
  subject    text NOT NULL,
  amount     bigint NOT NULL CHECK (amount >= 0),
  state      text NOT NULL CHECK (state IN ('held', 'used')),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (id, quota)
);
CREATE INDEX access_control_usage_count ON access_control_usage (quota, subject, created_at);

-- Limits that an administrator set, instead of the one in the policy.
CREATE TABLE access_control_limits (
  subject     text NOT NULL,
  quota       text NOT NULL,
  limit_value bigint NOT NULL CHECK (limit_value >= 0),
  set_by      text NOT NULL,
  set_at      timestamptz NOT NULL,
  PRIMARY KEY (subject, quota)
);
`,
  },
];

async function transaction<T>(pool: Pool, work: (tx: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    // Read committed, whatever the database's default is: after waiting for a lock, the next statement has to see what
    // the previous holder wrote.
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const lock = (tx: Queryable, key: string) =>
  tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`access-control:${key}`]);

/** Applies the missing migrations. Returns the versions it applied (empty when up to date). */
export function migrate(pool: Pool): Promise<number[]> {
  return transaction(pool, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    await tx.query(
      `CREATE TABLE IF NOT EXISTS access_control_migrations
         (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const { rows } = await tx.query<{ version: number }>("SELECT version FROM access_control_migrations");
    const done = new Set(rows.map((r) => Number(r.version)));
    const applied: number[] = [];
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await tx.query(m.sql);
      await tx.query("INSERT INTO access_control_migrations (version, name) VALUES ($1, $2)", [m.version, m.name]);
      applied.push(m.version);
    }
    return applied;
  });
}

type ActivationRow = {
  user_id: string;
  status: string;
  message: string | null;
  reason: string | null;
  requested_at: Date | null;
  updated_at: Date;
};

const asActivation = (r: ActivationRow): Activation => ({
  userId: r.user_id,
  status: r.status as ActivationStatus,
  message: r.message,
  reason: r.reason,
  requestedAt: r.requested_at && new Date(r.requested_at),
  updatedAt: new Date(r.updated_at),
});

function postgresActivation(pool: Pool): ActivationStore {
  /** Locks the person (a row may not exist yet), reads the status, and writes the step with its history. */
  const step = (
    userId: string,
    allowed: (from: ActivationStatus) => boolean,
    change: Omit<ActivationChange, "from" | "userId">,
    message: string | null,
  ) =>
    transaction(pool, async (tx) => {
      await lock(tx, `person:${userId}`);
      const { rows } = await tx.query<{ status: ActivationStatus }>(
        "SELECT status FROM access_control_activations WHERE user_id = $1",
        [userId],
      );
      const from = rows[0]?.status ?? "none";
      if (!allowed(from)) return { ok: false as const, status: from };
      const requestedAt = change.to === "pending" ? change.at : null;
      await tx.query(
        `INSERT INTO access_control_activations (user_id, status, message, reason, requested_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id) DO UPDATE SET status = $2, reason = $4, updated_at = $6`,
        [userId, change.to, message, change.reason, requestedAt, change.at],
      );
      await tx.query(
        `INSERT INTO access_control_history (user_id, from_status, to_status, actor_id, reason, at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, from, change.to, change.actorId, change.reason, change.at],
      );
      return { ok: true as const, change: { userId, from, ...change } };
    });

  return {
    async get(userId) {
      const { rows } = await pool.query<ActivationRow>("SELECT * FROM access_control_activations WHERE user_id = $1", [
        userId,
      ]);
      return rows[0] ? asActivation(rows[0]) : null;
    },
    request: ({ userId, message, now }) =>
      step(
        userId,
        (from) => from === "none",
        { to: "pending", actorId: userId, reason: null, at: now },
        message?.slice(0, 1000) ?? null,
      ),
    change: ({ userId, to, actorId, reason, expected, now }) =>
      step(
        userId,
        (from) => canChange(from, to) && (expected === undefined || expected === from),
        { to, actorId, reason: reason?.slice(0, 1000) ?? null, at: now },
        null,
      ),
    async list({ status, limit, offset }) {
      const { rows } = await pool.query<ActivationRow>(
        `SELECT * FROM access_control_activations WHERE $1::text IS NULL OR status = $1
          ORDER BY updated_at DESC, user_id LIMIT $2 OFFSET $3`,
        [status ?? null, limit, offset],
      );
      return rows.map(asActivation);
    },
    async history(userId) {
      const { rows } = await pool.query<{
        from_status: ActivationStatus;
        to_status: ActivationStatus;
        actor_id: string;
        reason: string | null;
        at: Date;
      }>("SELECT * FROM access_control_history WHERE user_id = $1 ORDER BY id", [userId]);
      return rows.map((r) => ({
        userId,
        from: r.from_status,
        to: r.to_status,
        actorId: r.actor_id,
        reason: r.reason,
        at: new Date(r.at),
      }));
    },
  };
}

function postgresQuota(pool: Pool): QuotaStore {
  async function usageOf(db: Queryable, claim: QuotaClaim, now: Date): Promise<QuotaUsage> {
    const { quota, subject, rule } = claim;
    const period = periodOf(rule, now);
    const count =
      rule.period === "active"
        ? { where: "AND state = 'held' AND created_at > $3", params: [staleBefore(claim, now)] }
        : period
          ? { where: "AND created_at >= $3 AND created_at < $4", params: [period.from, period.to] }
          : { where: "", params: [] };
    const { rows } = await db.query<{ used: string; limit_value: string | null }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS used,
              (SELECT limit_value::text FROM access_control_limits WHERE quota = $1 AND subject = $2) AS limit_value
         FROM access_control_usage WHERE quota = $1 AND subject = $2 ${count.where}`,
      [quota, subject, ...count.params],
    );
    const row = rows[0];
    if (!row) throw new Error("no usage row");
    return { quota, used: Number(row.used), limit: row.limit_value === null ? rule.limit : Number(row.limit_value) };
  }

  return {
    usage: (claims, now) => Promise.all(claims.map((claim) => usageOf(pool, claim, now))),

    reserve: (id, claims, now) =>
      transaction(pool, async (tx) => {
        // The id first, then every count in a fixed order, so two calls can never wait for each other.
        await lock(tx, `work:${id}`);
        for (const key of claims.map((c) => `count:${c.quota}:${c.subject}`).sort()) await lock(tx, key);

        const { rows } = await tx.query<{ quota: string; subject: string; amount: string; state: string }>(
          "SELECT quota, subject, amount::text, state FROM access_control_usage WHERE id = $1",
          [id],
        );
        if (rows.length > 0) {
          const same =
            rows.length === claims.length &&
            claims.every((c) =>
              rows.some(
                (r) =>
                  r.quota === c.quota && r.subject === c.subject && Number(r.amount) === c.amount && r.state === "held",
              ),
            );
          if (!same) throw new AccessConfigError("this reservation id was already used for other or finished work");
          return { ok: true };
        }

        for (const claim of claims) {
          const usage = await usageOf(tx, claim, now);
          if (usage.used + claim.amount > usage.limit) return { ok: false, exhausted: usage };
        }
        for (const c of claims)
          await tx.query(
            `INSERT INTO access_control_usage (id, quota, subject, amount, state, created_at)
             VALUES ($1, $2, $3, $4, 'held', $5)`,
            [id, c.quota, c.subject, c.amount, now],
          );
        return { ok: true };
      }),

    async settle(id, amounts = {}) {
      const { rowCount } = await pool.query(
        `UPDATE access_control_usage SET state = 'used', amount = COALESCE(($2::jsonb ->> quota)::bigint, amount)
          WHERE id = $1 AND state = 'held'`,
        [id, JSON.stringify(amounts)],
      );
      return (rowCount ?? 0) > 0;
    },
    async release(id) {
      const r = await pool.query("DELETE FROM access_control_usage WHERE id = $1 AND state = 'held'", [id]);
      return (r.rowCount ?? 0) > 0;
    },
    async refund(id) {
      const r = await pool.query("DELETE FROM access_control_usage WHERE id = $1", [id]);
      return (r.rowCount ?? 0) > 0;
    },
    async setLimit({ subject, quota, limit, actorId, now }) {
      if (limit === null) {
        await pool.query("DELETE FROM access_control_limits WHERE subject = $1 AND quota = $2", [subject, quota]);
        return;
      }
      await pool.query(
        `INSERT INTO access_control_limits (subject, quota, limit_value, set_by, set_at) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (subject, quota) DO UPDATE SET limit_value = $3, set_by = $4, set_at = $5`,
        [subject, quota, limit, actorId, now],
      );
    },
  };
}

function staleBefore(claim: QuotaClaim, now: Date): Date {
  return new Date(now.getTime() - (claim.rule.staleAfterMinutes ?? 0) * 60_000);
}

export function postgresStores(pool: Pool): { activation: ActivationStore; quota: QuotaStore } {
  return { activation: postgresActivation(pool), quota: postgresQuota(pool) };
}

/**
 * Counts work that was finished before, for an app that starts to use quotas while it already holds data. Goes over a
 * limit when it has to, and skips what is already counted, so it can run again. Returns how many rows it added.
 */
export async function recordUsage(
  db: Queryable,
  rows: readonly { id: string; quota: string; subject: string; amount: number; at: Date }[],
): Promise<number> {
  const r = await db.query(
    `INSERT INTO access_control_usage (id, quota, subject, amount, state, created_at)
     SELECT r.id, r.quota, r.subject, r.amount, 'used', r.at
       FROM jsonb_to_recordset($1::jsonb) AS r(id text, quota text, subject text, amount bigint, at timestamptz)
     ON CONFLICT (id, quota) DO NOTHING`,
    [JSON.stringify(rows)],
  );
  return r.rowCount ?? 0;
}

/** Everything these tables hold about one person, for a data request. */
export async function exportPerson(db: Queryable, userId: string): Promise<Record<string, unknown[]>> {
  const rows = async (sql: string, key: string) => (await db.query(sql, [key])).rows;
  const subject = userSubject(userId);
  return {
    activation: await rows("SELECT * FROM access_control_activations WHERE user_id = $1", userId),
    history: await rows("SELECT * FROM access_control_history WHERE user_id = $1 ORDER BY id", userId),
    usage: await rows("SELECT * FROM access_control_usage WHERE subject = $1 ORDER BY created_at", subject),
    limits: await rows("SELECT * FROM access_control_limits WHERE subject = $1", subject),
  };
}

/**
 * Removes one person, after the app removed the account. The id also disappears from what this person did as an
 * administrator. Without a row the status is `none`, so a new account has to ask again.
 */
export async function erasePerson(pool: Pool, userId: string): Promise<void> {
  const subject = userSubject(userId);
  await transaction(pool, async (tx) => {
    await lock(tx, `person:${userId}`);
    await tx.query("DELETE FROM access_control_activations WHERE user_id = $1", [userId]);
    await tx.query("DELETE FROM access_control_history WHERE user_id = $1", [userId]);
    await tx.query("DELETE FROM access_control_usage WHERE subject = $1", [subject]);
    await tx.query("DELETE FROM access_control_limits WHERE subject = $1", [subject]);
    await tx.query("UPDATE access_control_history SET actor_id = 'erased' WHERE actor_id = $1", [userId]);
    await tx.query("UPDATE access_control_limits SET set_by = 'erased' WHERE set_by = $1", [userId]);
  });
}

/**
 * Deletes usage that no longer counts. Pass the names of the quotas with the period `hour`, `day` or `month`; rows of
 * the current and the previous month always stay.
 */
export async function purgeUsage(db: Queryable, quotas: readonly string[], now: Date = new Date()): Promise<number> {
  const before = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const r = await db.query("DELETE FROM access_control_usage WHERE quota = ANY($1) AND created_at < $2", [
    [...quotas],
    before,
  ]);
  return r.rowCount ?? 0;
}
