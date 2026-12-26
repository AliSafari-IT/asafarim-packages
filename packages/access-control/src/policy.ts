/**
 * The rules of one app, and the pure function that applies them. Nothing here does I/O, so the same decision can be
 * tested without a database and is made the same way in every app.
 *
 * Every value that is not known (an action, a status) means "refuse".
 */

/** `none`: this person never asked. Only `approved` opens an action with `access: "approved"`. */
export const ACTIVATION_STATUSES = ["none", "pending", "approved", "rejected", "suspended", "revoked"] as const;
export type ActivationStatus = (typeof ACTIVATION_STATUSES)[number];

export type DenialReason =
  | "anonymous"
  | "account_suspended"
  | "activation_required"
  | "activation_pending"
  | "activation_rejected"
  | "activation_revoked"
  | "permission_missing"
  | "profile_incomplete"
  | "quota_exhausted"
  | "unavailable";

export interface QuotaRule {
  /** Whole units: runs, bytes, or money in millionths. */
  limit: number;
  /** `user`: each person has their own count. `app`: everyone shares one. */
  per: "user" | "app";
  /**
   * `hour`, `day`, `month`: counts from the start of the current UTC period. `total`: counts forever, until `refund`
   * (stored bytes). `active`: counts only what is running now.
   */
  period: "hour" | "day" | "month" | "total" | "active";
  /** Required for `active`: work that never reported back stops counting after this long. */
  staleAfterMinutes?: number;
}

export interface ActionRule {
  /**
   * `public`: anyone. `signed-in`: any account that is not suspended. `approved`: an account that an administrator of
   * this app approved.
   */
  access: "public" | "signed-in" | "approved";
  /** Also needs a role that carries this permission. */
  permission?: string;
  /** Also needs a complete profile (`profileComplete` of the guard). */
  profile?: boolean;
  /** Names from `quotas`. Such an action has to go through `reserve` or `run`. */
  quotas?: readonly string[];
}

export interface PolicyInput {
  /** Role name to permissions. */
  roles?: Record<string, readonly string[]>;
  quotas?: Record<string, QuotaRule>;
  actions: Record<string, ActionRule>;
}

export interface Policy<Action extends string = string, Quota extends string = string> {
  readonly actions: ReadonlyMap<string, ActionRule>;
  readonly quotas: ReadonlyMap<string, QuotaRule>;
  readonly roles: ReadonlyMap<string, readonly string[]>;
  /** Types only. */
  readonly _names?: { action: Action; quota: Quota };
}

export class AccessConfigError extends Error {
  constructor(message: string) {
    super(`@asafarim/access-control: ${message}`);
    this.name = "AccessConfigError";
  }
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const PERIODS = ["hour", "day", "month", "total", "active"];

/** Checks the rules once, at start-up, so a mistake stops the app instead of opening an action. */
export function definePolicy<const P extends PolicyInput>(
  input: P,
): Policy<Extract<keyof P["actions"], string>, Extract<keyof NonNullable<P["quotas"]>, string>> {
  const fail = (message: string): never => {
    throw new AccessConfigError(message);
  };
  const names = (kind: string, record: object) => {
    for (const name of Object.keys(record)) if (!NAME.test(name)) fail(`"${name}" is not a valid ${kind} name`);
  };
  const { actions, quotas = {}, roles = {} } = input as PolicyInput;
  names("action", actions);
  names("quota", quotas);
  names("role", roles);
  if (Object.keys(actions).length === 0) fail("the policy has no actions");

  for (const [name, q] of Object.entries(quotas)) {
    if (!Number.isSafeInteger(q.limit) || q.limit < 0) fail(`quota "${name}": limit must be a whole number, 0 or more`);
    if (q.per !== "user" && q.per !== "app") fail(`quota "${name}": per must be "user" or "app"`);
    if (!PERIODS.includes(q.period)) fail(`quota "${name}": unknown period`);
    const stale = q.staleAfterMinutes;
    if (q.period === "active" && stale === undefined) fail(`quota "${name}": "active" needs staleAfterMinutes`);
    if (stale !== undefined && (q.period !== "active" || !(Number.isFinite(stale) && stale > 0)))
      fail(`quota "${name}": staleAfterMinutes must be more than 0, and only goes with "active"`);
  }

  const granted = new Set(Object.values(roles).flat());
  for (const [name, a] of Object.entries(actions)) {
    if (!["public", "signed-in", "approved"].includes(a.access)) fail(`action "${name}": unknown access`);
    if (a.permission !== undefined && !granted.has(a.permission))
      fail(`action "${name}": no role carries the permission "${a.permission}"`);
    if (a.access === "public" && (a.permission !== undefined || a.profile))
      fail(`action "${name}": a public action cannot ask for a permission or a profile`);
    for (const quota of a.quotas ?? []) {
      const rule = Object.hasOwn(quotas, quota) ? quotas[quota] : undefined;
      if (!rule) return fail(`action "${name}": unknown quota "${quota}"`);
      if (a.access === "public" && rule.per === "user")
        fail(`action "${name}": a public action can only use quotas per app`);
    }
    if (new Set(a.quotas).size !== (a.quotas ?? []).length) fail(`action "${name}": the same quota twice`);
  }

  // Copies in maps: later changes to the input do nothing, and a name like "constructor" finds nothing.
  return {
    actions: new Map(Object.entries(actions).map(([k, v]) => [k, { ...v, quotas: [...(v.quotas ?? [])] }])),
    quotas: new Map(Object.entries(quotas).map(([k, v]) => [k, { ...v }])),
    roles: new Map(Object.entries(roles).map(([k, v]) => [k, [...v]])),
  };
}

/** What is known about the person at this moment. */
export interface Facts {
  /** Null: not signed in. */
  userId: string | null;
  status: ActivationStatus;
  roles: readonly string[];
  profileComplete: boolean;
  /** False when a quota of this action is used up. */
  quotaLeft: boolean;
}

export type Verdict = { allowed: true } | { allowed: false; reason: DenialReason };

const BY_STATUS: Record<Exclude<ActivationStatus, "approved">, DenialReason> = {
  none: "activation_required",
  pending: "activation_pending",
  rejected: "activation_rejected",
  suspended: "account_suspended",
  revoked: "activation_revoked",
};

/** The decision. A person who is refused for several reasons gets the first one they can do something about. */
export function decide(policy: Policy, action: string, facts: Facts): Verdict {
  const no = (reason: DenialReason): Verdict => ({ allowed: false, reason });
  const rule = policy.actions.get(action);
  if (!rule) return no("unavailable");
  if (rule.access !== "public") {
    if (!facts.userId) return no("anonymous");
    if (!ACTIVATION_STATUSES.includes(facts.status)) return no("unavailable");
    if (facts.status === "suspended") return no("account_suspended");
    if (rule.access !== "signed-in" && facts.status !== "approved") return no(BY_STATUS[facts.status]);
    if (rule.permission !== undefined) {
      const needed = rule.permission;
      if (!facts.roles.some((role) => policy.roles.get(role)?.includes(needed))) return no("permission_missing");
    }
    if (rule.profile && facts.profileComplete !== true) return no("profile_incomplete");
  }
  if (rule.quotas?.length && facts.quotaLeft !== true) return no("quota_exhausted");
  return { allowed: true };
}
