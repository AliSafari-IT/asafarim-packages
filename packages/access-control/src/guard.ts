import { randomUUID } from "node:crypto";

import {
  AccessConfigError,
  type ActionRule,
  type ActivationStatus,
  type DenialReason,
  type Facts,
  type Policy,
  type QuotaRule,
  decide,
} from "./policy.ts";
import {
  APP_SUBJECT,
  type ActivationStore,
  type QuotaClaim,
  type QuotaStore,
  type QuotaUsage,
  periodOf,
  userSubject,
} from "./stores.ts";

export interface QuotaDetail {
  name: string;
  /** Only for a person's own quota. How much the whole app uses is nobody else's business. */
  used?: number;
  limit?: number;
  /** When a new period starts. */
  resetsAt?: Date;
}

export type Decision =
  | { allowed: true; userId: string | null }
  | { allowed: false; userId: string | null; reason: DenialReason; quota?: QuotaDetail };

export type Denied = Extract<Decision, { allowed: false }>;

/** For the app's own audit trail. Never holds an address, a name or an IP. */
export interface DecisionEvent {
  at: Date;
  action: string;
  userId: string | null;
  allowed: boolean;
  reason?: DenialReason;
  source: "request" | "worker";
}

/** Thrown by `require` and `run`. `denialResponse` turns it into an answer. */
export class AccessDeniedError extends Error {
  constructor(
    readonly action: string,
    readonly decision: Denied,
  ) {
    super(`"${action}" refused: ${decision.reason}`);
    this.name = "AccessDeniedError";
  }
}

const TRUSTED = Symbol("trusted user");
/** A person known from the app's own records instead of a session. */
export interface TrustedUser {
  readonly [TRUSTED]: string;
}

/**
 * For background work: the id comes from a job that the app itself stored. Never pass an id from a request; pass the
 * request.
 */
export function trustedUser(userId: string): TrustedUser {
  if (!userId) throw new AccessConfigError("trustedUser needs an id");
  return { [TRUSTED]: userId };
}

export type Who = Request | TrustedUser;

export interface GuardOptions<A extends string, Q extends string> {
  policy: Policy<A, Q>;
  /** The signed-in account, or null. Any sign-in works, as long as it is checked on the server. */
  authenticate(request: Request): Promise<{ id: string } | null>;
  /** Needed for `trustedUser`: does the account still exist, and is it not disabled? */
  accountActive?(userId: string): Promise<boolean>;
  /** Needed when an action asks for a permission. */
  rolesOf?(userId: string): Promise<readonly string[]>;
  /** Needed when an action asks for a profile. */
  profileComplete?(userId: string): Promise<boolean>;
  activation: ActivationStore;
  /** Needed when an action has quotas. */
  quota?: QuotaStore;
  /** For the app's audit trail. A failure is reported to `onError` and does not change the decision. */
  onDecision?(event: DecisionEvent): void | Promise<void>;
  /** A check that failed, so that the action was refused. Default: `console.error` with the name of the error only. */
  onError?(error: unknown, context: string): void;
  now?(): Date;
}

export type Amounts<Q extends string> = Partial<Record<Q, number>>;

export interface ReserveOptions<Q extends string> {
  /** To find the reservation again from another process, or to retry the same work. Never take it from a request. */
  id?: string;
  /** What the work takes from each quota at most. Default 1. */
  amounts?: Amounts<Q>;
}

export interface Reservation<Q extends string = string> {
  id: string;
  userId: string | null;
  /** The work is done. Pass what it really took, when that differs. */
  settle(amounts?: Amounts<Q>): Promise<boolean>;
  /** Nothing was started or paid. */
  release(): Promise<boolean>;
}

/** How much a person used of one quota of their own. */
export interface UsageDetail {
  name: string;
  period: QuotaRule["period"];
  used: number;
  limit: number;
  /** When a new period starts. Not for `total` and `active`. */
  resetsAt?: Date;
}

export interface Overview {
  userId: string | null;
  status: ActivationStatus;
  actions: Record<string, Decision>;
}

export interface Guard<A extends string = string, Q extends string = string> {
  /** May this person do this now? Changes nothing. For an action with quotas this is a preview: use `reserve`. */
  check(who: Who, action: A): Promise<Decision>;
  /** `check`, but throws `AccessDeniedError`. Not for actions with quotas. */
  require(who: Who, action: A): Promise<{ userId: string | null }>;
  /** Checks and takes the quotas in one step. Call `settle` or `release` afterwards. */
  reserve(
    who: Who,
    action: A,
    options?: ReserveOptions<Q>,
  ): Promise<{ allowed: true; reservation: Reservation<Q> } | Denied>;
  /**
   * `reserve`, the work, then `settle`. Throws `AccessDeniedError` when refused. When the work throws, its quota stays
   * used, because money may have been spent; call `reservation.release()` first when nothing was.
   */
  run<T>(
    who: Who,
    action: A,
    work: (reservation: Reservation<Q>) => Promise<T>,
    options?: ReserveOptions<Q>,
  ): Promise<T>;
  /** Ends a reservation by its id, for example from a worker. */
  settle(id: string, amounts?: Amounts<Q>): Promise<boolean>;
  release(id: string): Promise<boolean>;
  /** Gives back finished work, such as the bytes of a deleted file. */
  refund(id: string): Promise<boolean>;
  /** Who this is, or null. Throws when it cannot be checked. */
  identify(who: Who): Promise<string | null>;
  /** Every action for one person, so a page can show what is open. Not a permission by itself. */
  overview(who: Who): Promise<Overview>;
  /**
   * What this person used of their own quotas; an empty list when nobody is signed in. Quotas of the whole app are left
   * out: how much others use is nobody else's business. Throws when it cannot be read.
   */
  usage(who: Who): Promise<UsageDetail[]>;
}

export function createGuard<A extends string, Q extends string>(o: GuardOptions<A, Q>): Guard<A, Q> {
  const { policy } = o;
  const now = () => o.now?.() ?? new Date();
  const onError =
    o.onError ??
    ((error: unknown, context: string) =>
      console.error(`[access-control] ${context}: ${error instanceof Error ? error.name : "error"}`));

  for (const [name, rule] of policy.actions) {
    if (rule.permission !== undefined && !o.rolesOf) throw new AccessConfigError(`action "${name}" needs rolesOf`);
    if (rule.profile && !o.profileComplete) throw new AccessConfigError(`action "${name}" needs profileComplete`);
    if (rule.quotas?.length && !o.quota) throw new AccessConfigError(`action "${name}" needs a quota store`);
  }

  function quotaStore(): QuotaStore {
    if (!o.quota) throw new AccessConfigError("this guard has no quota store");
    return o.quota;
  }

  async function identify(who: Who): Promise<string | null> {
    if (who instanceof Request) return (await o.authenticate(who))?.id || null;
    const id = who[TRUSTED];
    if (typeof id !== "string") throw new AccessConfigError("pass a Request or trustedUser(id)");
    if (!o.accountActive) throw new AccessConfigError("trustedUser needs accountActive");
    return (await o.accountActive(id)) === true ? id : null;
  }

  function claimsOf(rule: ActionRule, userId: string | null, amounts: Amounts<string> = {}): QuotaClaim[] {
    for (const name of Object.keys(amounts))
      if (!rule.quotas?.includes(name)) throw new AccessConfigError(`this action does not use the quota "${name}"`);
    return (rule.quotas ?? []).map((quota) => {
      const definition = policy.quotas.get(quota);
      if (!definition) throw new AccessConfigError(`unknown quota "${quota}"`);
      if (definition.per === "user" && !userId) throw new AccessConfigError(`quota "${quota}" needs a person`);
      const amount = wholeAmount(quota, amounts[quota] ?? 1);
      return {
        quota,
        rule: definition,
        subject: definition.per === "user" ? userSubject(userId!) : APP_SUBJECT,
        amount,
      };
    });
  }

  /** Everything but the quotas. Reads only what the rule asks for. */
  async function factsFor(rule: ActionRule, userId: string | null): Promise<Facts> {
    const facts: Facts = { userId, status: "none", roles: [], profileComplete: false, quotaLeft: true };
    if (!userId || rule.access === "public") return facts;
    const [activation, roles, profileComplete] = await Promise.all([
      o.activation.get(userId),
      rule.permission === undefined ? [] : o.rolesOf!(userId),
      rule.profile ? o.profileComplete!(userId) : false,
    ]);
    return { ...facts, status: activation ? activation.status : "none", roles, profileComplete };
  }

  function exhausted(userId: string | null, claims: readonly QuotaClaim[], usage: QuotaUsage): Denied {
    const rule = claims.find((c) => c.quota === usage.quota)?.rule;
    const period = rule && periodOf(rule, now());
    return {
      allowed: false,
      userId,
      reason: "quota_exhausted",
      quota: {
        name: usage.quota,
        ...(rule?.per === "user" ? { used: usage.used, limit: usage.limit } : {}),
        ...(period ? { resetsAt: period.to } : {}),
      },
    };
  }

  async function evaluate(who: Who, action: string, known?: { userId: string | null }): Promise<Decision> {
    let userId: string | null = known?.userId ?? null;
    try {
      const rule = policy.actions.get(action);
      if (!rule) return { allowed: false, userId, reason: "unavailable" };
      // A public page must not depend on the database or the sign-in.
      if (!known && rule.access !== "public") userId = await identify(who);
      const verdict = decide(policy, action, await factsFor(rule, userId));
      if (!verdict.allowed) return { ...verdict, userId };
      if (rule.quotas?.length) {
        const claims = claimsOf(rule, userId);
        const full = (await quotaStore().usage(claims, now())).find((u) => u.used >= u.limit);
        if (full) return exhausted(userId, claims, full);
      }
      return { allowed: true, userId };
    } catch (error) {
      onError(error, `could not check "${action}", refused`);
      return { allowed: false, userId, reason: "unavailable" };
    }
  }

  async function report(who: Who, action: string, decision: Decision) {
    if (!o.onDecision) return;
    try {
      await o.onDecision({
        at: now(),
        action,
        userId: decision.userId,
        allowed: decision.allowed,
        ...(decision.allowed ? {} : { reason: decision.reason }),
        source: who instanceof Request ? "request" : "worker",
      });
    } catch (error) {
      onError(error, "onDecision failed");
    }
  }

  const settle = (id: string, amounts?: Amounts<string>) => {
    const checked = Object.entries(amounts ?? {}).map(([quota, n]) => [quota, wholeAmount(quota, n ?? 0)]);
    return quotaStore().settle(id, Object.fromEntries(checked));
  };
  const release = (id: string) => quotaStore().release(id);

  async function reserve(who: Who, action: A, options: ReserveOptions<Q> = {}) {
    const rule = policy.actions.get(action);
    if (rule && !rule.quotas?.length) throw new AccessConfigError(`action "${action}" has no quotas: use require`);
    // A mistake in the call is thrown. Only what goes wrong at run time becomes "unavailable".
    if (rule)
      for (const [q, n] of Object.entries(options.amounts ?? {})) wholeAmount(q, (n as number | undefined) ?? 1);
    let decision: Decision = { allowed: false, userId: null, reason: "unavailable" };
    let reservation: Reservation<Q> | undefined;
    try {
      if (rule) {
        const userId = rule.access === "public" ? null : await identify(who);
        const verdict = decide(policy, action, await factsFor(rule, userId));
        decision = { ...verdict, userId };
        if (verdict.allowed) {
          const id = options.id ?? randomUUID();
          const claims = claimsOf(rule, userId, options.amounts);
          const result = await quotaStore().reserve(id, claims, now());
          if (result.ok)
            reservation = { id, userId, settle: (amounts) => settle(id, amounts), release: () => release(id) };
          else decision = exhausted(userId, claims, result.exhausted);
        }
      }
    } catch (error) {
      onError(error, `could not reserve "${action}", refused`);
      decision = { allowed: false, userId: decision.userId, reason: "unavailable" };
    }
    await report(who, action, decision);
    if (!decision.allowed) return decision;
    return { allowed: true as const, reservation: reservation! };
  }

  return {
    async check(who, action) {
      const decision = await evaluate(who, action);
      await report(who, action, decision);
      return decision;
    },
    async require(who, action) {
      if (policy.actions.get(action)?.quotas?.length)
        throw new AccessConfigError(`action "${action}" has quotas: use reserve or run`);
      const decision = await evaluate(who, action);
      await report(who, action, decision);
      if (!decision.allowed) throw new AccessDeniedError(action, decision);
      return { userId: decision.userId };
    },
    reserve,
    async run(who, action, work, options) {
      const result = await reserve(who, action, options);
      if (!result.allowed) throw new AccessDeniedError(action, result);
      const { reservation } = result;
      try {
        return await work(reservation);
      } finally {
        // Does nothing when the work already settled or released. If it fails, the units stay reserved, which only
        // makes the limit stricter.
        await reservation.settle().catch((error: unknown) => onError(error, "could not settle a reservation"));
      }
    },
    settle,
    release,
    refund: (id) => quotaStore().refund(id),
    identify,
    async overview(who) {
      let userId: string | null = null;
      let status: ActivationStatus = "none";
      let known = true;
      try {
        userId = await identify(who);
        if (userId) status = (await o.activation.get(userId))?.status ?? "none";
      } catch (error) {
        onError(error, "could not read the account");
        known = false;
      }
      const entries = await Promise.all(
        [...policy.actions.keys()].map(
          async (action) => [action, await evaluate(who, action, known ? { userId } : undefined)] as const,
        ),
      );
      return { userId, status, actions: Object.fromEntries(entries) };
    },
    async usage(who) {
      const userId = await identify(who);
      return userId ? usageOf(policy, o.quota, userId, now()) : [];
    },
  };
}

/** The quotas per person of a policy, with what one person used. */
export async function usageOf(
  policy: Policy,
  store: QuotaStore | undefined,
  userId: string,
  now: Date,
): Promise<UsageDetail[]> {
  const claims: QuotaClaim[] = [...policy.quotas]
    .filter(([, rule]) => rule.per === "user")
    .map(([quota, rule]) => ({ quota, rule, subject: userSubject(userId), amount: 0 }));
  if (!store || claims.length === 0) return [];
  const counts = new Map((await store.usage(claims, now)).map((u) => [u.quota, u]));
  return claims.map(({ quota, rule }) => {
    const count = counts.get(quota);
    if (!count) throw new Error(`the store did not answer for the quota "${quota}"`);
    const period = periodOf(rule, now);
    return {
      name: quota,
      period: rule.period,
      used: count.used,
      limit: count.limit,
      ...(period ? { resetsAt: period.to } : {}),
    };
  });
}

function wholeAmount(quota: string, amount: number): number {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new AccessConfigError(`the amount for "${quota}" must be a whole number, 0 or more`);
  return amount;
}
