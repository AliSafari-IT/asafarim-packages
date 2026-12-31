/**
 * `@asafarim/access-control/admin`: what an administrator of this app can do. Every function takes the request and
 * asks the guard first, so none of them can be reached without the check.
 *
 *   const admin = createAccessAdmin({ guard, policy, activation, quota, manage: "access.manage" });
 *   await admin.setStatus(request, { userId, to: "approved" });
 */
import { type Guard, type UsageDetail, usageOf } from "./guard.ts";
import { AccessConfigError, type ActivationStatus, type Policy } from "./policy.ts";
import {
  APP_SUBJECT,
  type Activation,
  type ActivationChange,
  type ActivationStore,
  type ChangeResult,
  type QuotaStore,
  userSubject,
} from "./stores.ts";

export interface AccessAdminOptions<A extends string, Q extends string> {
  guard: Guard<A, Q>;
  policy: Policy<A, Q>;
  activation: ActivationStore;
  quota?: QuotaStore;
  /** The action that guards all of this. It must ask for a permission. */
  manage: NoInfer<A>;
  /** After a change, for example to tell the person. A failure goes to `onError`; the change stays. */
  onChange?(change: ActivationChange): void | Promise<void>;
  onError?(error: unknown, context: string): void;
  now?(): Date;
}

export type StatusResult = ChangeResult | { ok: false; error: "own_account" };

export interface AccessAdmin<Q extends string = string> {
  list(request: Request, input?: { status?: ActivationStatus; offset?: number }): Promise<Activation[]>;
  history(request: Request, userId: string): Promise<ActivationChange[]>;
  /** Approve, reject, suspend or revoke. An administrator cannot change their own status. */
  setStatus(
    request: Request,
    input: { userId: string; to: ActivationStatus; reason?: string; expected?: ActivationStatus },
  ): Promise<StatusResult>;
  /** What one person used of their own quotas, with the limits that hold for them. */
  usage(request: Request, userId: string): Promise<UsageDetail[]>;
  /** A limit for one person, or for the whole app (`userId: null`). `limit: null` goes back to the policy. */
  setLimit(request: Request, input: { userId: string | null; quota: Q; limit: number | null }): Promise<void>;
}

export const PAGE_SIZE = 50;

export function createAccessAdmin<A extends string, Q extends string>(o: AccessAdminOptions<A, Q>): AccessAdmin<Q> {
  const rule = o.policy.actions.get(o.manage);
  if (!rule?.permission || rule.quotas?.length)
    throw new AccessConfigError(`"${o.manage}" must be an action with a permission and without quotas`);
  const now = () => o.now?.() ?? new Date();

  async function administrator(request: Request): Promise<string> {
    const { userId } = await o.guard.require(request, o.manage);
    if (!userId) throw new AccessConfigError("an administrator needs an account");
    return userId;
  }

  return {
    async list(request, { status, offset = 0 } = {}) {
      await administrator(request);
      return o.activation.list({ ...(status ? { status } : {}), limit: PAGE_SIZE, offset });
    },
    async history(request, userId) {
      await administrator(request);
      return o.activation.history(userId);
    },
    async setStatus(request, { userId, to, reason, expected }) {
      const actorId = await administrator(request);
      if (actorId === userId) return { ok: false, error: "own_account" };
      const result = await o.activation.change({
        userId,
        to,
        actorId,
        reason: reason?.trim() || null,
        ...(expected ? { expected } : {}),
        now: now(),
      });
      if (result.ok && o.onChange) {
        try {
          await o.onChange(result.change);
        } catch (error) {
          o.onError?.(error, "onChange failed");
        }
      }
      return result;
    },
    async usage(request, userId) {
      await administrator(request);
      return usageOf(o.policy, o.quota, userId, now());
    },
    async setLimit(request, { userId, quota, limit }) {
      const actorId = await administrator(request);
      const definition = o.policy.quotas.get(quota);
      if (!definition || !o.quota) throw new AccessConfigError(`unknown quota "${quota}"`);
      if ((definition.per === "app") !== (userId === null))
        throw new AccessConfigError(`quota "${quota}" is per ${definition.per}`);
      if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0))
        throw new AccessConfigError("a limit is a whole number, 0 or more");
      const subject = userId === null ? APP_SUBJECT : userSubject(userId);
      await o.quota.setLimit({ subject, quota, limit, actorId, now: now() });
    },
  };
}
