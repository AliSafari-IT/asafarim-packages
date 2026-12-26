import { describe, expect, it } from "vitest";

import { ACTIVATION_STATUSES, type Facts, type PolicyInput, decide, definePolicy } from "../src/index.ts";
import { canChange, periodOf } from "../src/stores.ts";

const policy = definePolicy({
  roles: { admin: ["people.manage"], editor: ["text.edit"] },
  quotas: { runs: { limit: 2, per: "user", period: "day" }, guests: { limit: 5, per: "app", period: "day" } },
  actions: {
    "page.read": { access: "public" },
    "demo.run": { access: "public", quotas: ["guests"] },
    "profile.edit": { access: "signed-in" },
    "text.edit": { access: "approved", permission: "text.edit" },
    "report.run": { access: "approved", profile: true, quotas: ["runs"] },
  },
});
const ok: Facts = { userId: "u1", status: "approved", roles: ["editor"], profileComplete: true, quotaLeft: true };

describe("decide", () => {
  it.each([
    ["anonymous", "report.run", { userId: null }],
    ["account_suspended", "report.run", { status: "suspended" }],
    ["account_suspended", "profile.edit", { status: "suspended" }],
    ["activation_required", "report.run", { status: "none" }],
    ["activation_pending", "report.run", { status: "pending" }],
    ["activation_rejected", "report.run", { status: "rejected" }],
    ["activation_revoked", "report.run", { status: "revoked" }],
    ["permission_missing", "text.edit", { roles: ["admin"] }],
    ["permission_missing", "text.edit", { roles: ["owner"] }],
    ["profile_incomplete", "report.run", { profileComplete: false }],
    ["quota_exhausted", "report.run", { quotaLeft: false }],
    ["quota_exhausted", "demo.run", { userId: null, quotaLeft: false }],
    ["unavailable", "no.such.action", {}],
    ["unavailable", "constructor", {}],
    ["unavailable", "report.run", { status: "active" as never }],
    ["unavailable", "report.run", { status: undefined as never }],
  ] as const)("answers %s for %s", (reason, action, facts) => {
    expect(decide(policy, action, { ...ok, ...facts })).toEqual({ allowed: false, reason });
  });

  it("allows what the rules allow", () => {
    for (const action of policy.actions.keys()) expect(decide(policy, action, ok)).toEqual({ allowed: true });
    expect(decide(policy, "page.read", { ...ok, userId: null, status: "none" })).toEqual({ allowed: true });
    expect(decide(policy, "profile.edit", { ...ok, status: "none", roles: [] })).toEqual({ allowed: true });
  });

  it("opens an approval action only for an approved person, in every combination", () => {
    for (const status of ACTIVATION_STATUSES)
      for (const userId of ["u1", null])
        for (const profileComplete of [true, false])
          for (const quotaLeft of [true, false])
            expect(
              decide(policy, "report.run", { userId, status, roles: [], profileComplete, quotaLeft }).allowed,
            ).toBe(userId !== null && status === "approved" && profileComplete && quotaLeft);
  });

  it("does not treat a truthy value as yes", () => {
    expect(decide(policy, "report.run", { ...ok, profileComplete: "no" as never }).allowed).toBe(false);
    expect(decide(policy, "report.run", { ...ok, quotaLeft: 1 as never }).allowed).toBe(false);
  });
});

describe("definePolicy", () => {
  const a = { access: "approved" } as const;
  it.each<[string, PolicyInput]>([
    ["no actions", { actions: {} }],
    ["unknown access", { actions: { x: { access: "everyone" as never } } }],
    ["unknown quota", { actions: { x: { ...a, quotas: ["runs"] } } }],
    ["quota named like a built-in", { actions: { x: { ...a, quotas: ["toString"] } } }],
    [
      "the same quota twice",
      { actions: { x: { ...a, quotas: ["q", "q"] } }, quotas: { q: { limit: 1, per: "app", period: "day" } } },
    ],
    ["permission nobody has", { actions: { x: { ...a, permission: "p" } } }],
    ["public with a permission", { actions: { x: { access: "public", permission: "p" } }, roles: { r: ["p"] } }],
    [
      "public with a quota per person",
      { actions: { x: { access: "public", quotas: ["q"] } }, quotas: { q: { limit: 1, per: "user", period: "day" } } },
    ],
    ["negative limit", { actions: { x: a }, quotas: { q: { limit: -1, per: "user", period: "day" } } }],
    ["limit NaN", { actions: { x: a }, quotas: { q: { limit: NaN, per: "user", period: "day" } } }],
    ["unknown period", { actions: { x: a }, quotas: { q: { limit: 1, per: "user", period: "week" as never } } }],
    ["active without an end", { actions: { x: a }, quotas: { q: { limit: 1, per: "user", period: "active" } } }],
  ])("refuses %s", (_, input) => {
    expect(() => definePolicy(input)).toThrow(/access-control/);
  });

  it("is not changed by later changes to its input", () => {
    const actions: PolicyInput["actions"] = { x: { access: "approved" } };
    const p = definePolicy({ actions });
    actions.x!.access = "public";
    expect(decide(p, "x", { ...ok, status: "none" }).allowed).toBe(false);
  });
});

describe("steps and periods", () => {
  it("allows only sensible steps", () => {
    const steps = ACTIVATION_STATUSES.flatMap((from) =>
      ACTIVATION_STATUSES.filter((to) => canChange(from, to)).map((to) => `${from}>${to}`),
    );
    expect(steps.sort()).toEqual(
      [
        ...["none", "pending", "rejected", "suspended", "revoked"].map((s) => `${s}>approved`),
        ...["none", "pending"].map((s) => `${s}>rejected`),
        ...["none", "pending", "approved", "rejected", "revoked"].map((s) => `${s}>suspended`),
        ...["approved", "suspended"].map((s) => `${s}>revoked`),
      ].sort(),
    );
  });

  it("counts periods in UTC", () => {
    const at = new Date("2031-12-31T23:30:00Z");
    const end = (period: "hour" | "day" | "month") => periodOf({ limit: 1, per: "app", period }, at)?.to.toISOString();
    expect([end("hour"), end("day"), end("month")]).toEqual(Array(3).fill("2032-01-01T00:00:00.000Z"));
    expect(periodOf({ limit: 1, per: "app", period: "total" }, at)).toBeNull();
  });
});
