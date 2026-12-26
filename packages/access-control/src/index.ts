/** `@asafarim/access-control`: the rules and the decision. No I/O and no server code, so it is safe in a browser. */
export { ACTIVATION_STATUSES, AccessConfigError, decide, definePolicy } from "./policy.ts";
export type {
  ActionRule,
  ActivationStatus,
  DenialReason,
  Facts,
  Policy,
  PolicyInput,
  QuotaRule,
  Verdict,
} from "./policy.ts";
