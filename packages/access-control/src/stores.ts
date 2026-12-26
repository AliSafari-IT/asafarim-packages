/** What the guard needs from the app's database. `./postgres` has a ready version of both. */
import type { ActivationStatus, QuotaRule } from "./policy.ts";

export interface Activation {
  userId: string;
  status: ActivationStatus;
  /** What the person wrote with the request. */
  message: string | null;
  /** Why an administrator chose this status. */
  reason: string | null;
  requestedAt: Date | null;
  updatedAt: Date;
}

/** One change of status, kept as history. */
export interface ActivationChange {
  userId: string;
  from: ActivationStatus;
  to: ActivationStatus;
  /** The administrator, the person (a request), or `system` (an import). */
  actorId: string;
  reason: string | null;
  at: Date;
}

export type ChangeResult =
  | { ok: true; change: ActivationChange }
  /** `status` is what it is now: somebody else was faster, or the step makes no sense from here. */
  | { ok: false; status: ActivationStatus };

export interface ActivationStore {
  /** Null when this person never asked. */
  get(userId: string): Promise<Activation | null>;
  /** From `none` to `pending`. Any other status stays as it is, so asking again changes nothing. */
  request(input: { userId: string; message: string | null; now: Date }): Promise<ChangeResult>;
  /** Must be atomic per person, and keep the history in the same transaction. See `canChange`. */
  change(input: {
    userId: string;
    to: ActivationStatus;
    actorId: string;
    reason: string | null;
    /** Refuse when the status is no longer this one. */
    expected?: ActivationStatus;
    now: Date;
  }): Promise<ChangeResult>;
  list(input: { status?: ActivationStatus; limit: number; offset: number }): Promise<Activation[]>;
  history(userId: string): Promise<ActivationChange[]>;
}

/** The steps an administrator can take. `suspended` also works before a person ever asked, to block them. */
const FROM: Partial<Record<ActivationStatus, readonly ActivationStatus[]>> = {
  approved: ["none", "pending", "rejected", "suspended", "revoked"],
  rejected: ["none", "pending"],
  suspended: ["none", "pending", "approved", "rejected", "revoked"],
  revoked: ["approved", "suspended"],
};

export function canChange(from: ActivationStatus, to: ActivationStatus): boolean {
  return FROM[to]?.includes(from) ?? false;
}

/** One quota that an action takes from. */
export interface QuotaClaim {
  quota: string;
  rule: QuotaRule;
  /** Whose count: `app`, or `user:<id>`. */
  subject: string;
  amount: number;
}

export interface QuotaUsage {
  quota: string;
  used: number;
  /** The limit of the policy, or the one an administrator set for this subject. */
  limit: number;
}

export type ReserveResult = { ok: true } | { ok: false; exhausted: QuotaUsage };

export interface QuotaStore {
  usage(claims: readonly QuotaClaim[], now: Date): Promise<QuotaUsage[]>;
  /**
   * Takes all claims or none. Must be atomic: of two parallel calls for the last unit, one is refused. An `id` that is
   * still open with the same claims is accepted again (a retry); any other use of a known `id` throws.
   */
  reserve(id: string, claims: readonly QuotaClaim[], now: Date): Promise<ReserveResult>;
  /** The work is done. `amounts`: what it really took, when that differs. False when nothing was open under this id. */
  settle(id: string, amounts?: Readonly<Record<string, number>>): Promise<boolean>;
  /** The work never started: gives back what is open. */
  release(id: string): Promise<boolean>;
  /** Gives back finished work too, such as the bytes of a deleted file. */
  refund(id: string): Promise<boolean>;
  /** Null: back to the limit of the policy. */
  setLimit(input: { subject: string; quota: string; limit: number | null; actorId: string; now: Date }): Promise<void>;
}

export const userSubject = (userId: string) => `user:${userId}`;
export const APP_SUBJECT = "app";

/** The start and the end of the current period, or null for `total` and `active`. */
export function periodOf(rule: QuotaRule, now: Date): { from: Date; to: Date } | null {
  const [y, m, d, h] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()];
  const span = (from: number, to: number) => ({ from: new Date(from), to: new Date(to) });
  if (rule.period === "hour") return span(Date.UTC(y, m, d, h), Date.UTC(y, m, d, h + 1));
  if (rule.period === "day") return span(Date.UTC(y, m, d), Date.UTC(y, m, d + 1));
  if (rule.period === "month") return span(Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1));
  return null;
}
