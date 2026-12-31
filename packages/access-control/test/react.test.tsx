// @vitest-environment jsdom
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccessDashboard, AccessProvider, ManageAccess, ProtectedAction } from "../src/react.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Answer = { status: number; body: unknown };
let host: HTMLElement;
let root: Root;
let calls: { url: string; body: unknown }[];
let answers: Record<string, Answer>;

const render = (ui: React.ReactNode) => act(async () => root.render(ui));
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name);
const click = (name: string) => act(async () => button(name)!.click());

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  calls = [];
  answers = {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers[url.split("?")[0]!];
    if (!answer) throw new Error("offline");
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const me = (status: string, action: object): Answer => ({
  status: 200,
  body: { signedIn: true, status, actions: { run: action } },
});
const page = (
  <AccessProvider labels={{ reasons: { activation_pending: "Even geduld" } }}>
    <ProtectedAction action="run">secret button</ProtectedAction>
  </AccessProvider>
);

describe("ProtectedAction", () => {
  it("shows an open action", async () => {
    answers["/api/access/me"] = me("approved", { allowed: true });
    await render(page);
    expect(host.textContent).toBe("secret button");
  });

  it("stays closed when the server fails, is offline, or does not know the action", async () => {
    await render(page);
    expect(host.textContent).toBe("This is not available right now.");
    for (const answer of [
      { status: 503, body: { error: "unavailable" } },
      { status: 200, body: { signedIn: true, status: "approved", actions: {} } },
    ]) {
      answers["/api/access/me"] = answer;
      await render(null);
      await render(page);
      expect(host.textContent).toBe("This is not available right now.");
    }
  });

  it("asks for access, then shows the new state in the app's own words", async () => {
    answers["/api/access/me"] = me("none", { allowed: false, reason: "activation_required" });
    answers["/api/access/request"] = { status: 503, body: {} };
    await render(page);
    host.querySelector("textarea")!.value = "For my thesis";
    await click("Ask for access");
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Something went wrong. Try again.");

    answers["/api/access/request"] = { status: 200, body: { status: "pending" } };
    answers["/api/access/me"] = me("pending", { allowed: false, reason: "activation_pending" });
    await click("Ask for access");
    expect(calls).toContainEqual({ url: "/api/access/request", body: { message: "For my thesis" } });
    expect(host.textContent).toBe("Even geduld");
  });
});

describe("ManageAccess", () => {
  it("sends the status it showed, and says when somebody else was faster", async () => {
    answers["/api/access/me"] = me("approved", { allowed: true });
    answers["/api/access/admin/people"] = {
      status: 200,
      body: { people: [{ userId: "u1", name: "bob@mail.example", status: "pending", message: "<b>hi</b>" }] },
    };
    answers["/api/access/admin/status"] = { status: 409, body: { error: "status_changed", status: "approved" } };
    await render(
      <AccessProvider>
        <ManageAccess />
      </AccessProvider>,
    );
    expect(host.querySelector("tbody")!.textContent).toContain("bob@mail.example<b>hi</b>");
    expect(button("Withdraw access")).toBeUndefined();
    await click("Approve");
    expect(calls).toContainEqual({
      url: "/api/access/admin/status",
      body: { userId: "u1", to: "approved", expected: "pending" },
    });
    expect(host.querySelector("[role=alert]")?.textContent).toMatch(/Somebody else/);
  });

  const admin = (
    <AccessProvider>
      <ManageAccess quotas={{ spend: { label: "Money", format: (n) => `${n / 100} euro` } }} />
    </AccessProvider>
  );
  const bob = { userId: "u1", name: "Bob", status: "pending", message: null };

  it("says what was done, and does not call a failure an empty list", async () => {
    answers["/api/access/me"] = me("approved", { allowed: true });
    answers["/api/access/admin/people"] = { status: 503, body: {} };
    await render(admin);
    expect(host.textContent).not.toContain("Nobody here.");
    answers["/api/access/admin/people"] = { status: 200, body: { people: [bob] } };
    await click("Try again");
    answers["/api/access/admin/status"] = { status: 200, body: { status: "approved" } };
    answers["/api/access/admin/people"] = { status: 200, body: { people: [] } };
    await click("Approve");
    expect(host.querySelector("[role=status]")?.textContent).toBe("Bob: Approved");
    expect(host.textContent).toContain("Nobody here.");
  });

  it("opens the history and the limits of one person", async () => {
    answers["/api/access/me"] = me("approved", { allowed: true });
    answers["/api/access/admin/people"] = { status: 200, body: { people: [bob] } };
    answers["/api/access/admin/history"] = {
      status: 200,
      body: { history: [{ to: "suspended", actorId: "system", actorName: null, reason: "Spam", at: "2031-05-20" }] },
    };
    const quota = { name: "spend", period: "total", used: 100, limit: 500 };
    answers["/api/access/admin/usage"] = { status: 200, body: { quotas: [quota] } };
    await render(admin);
    await click("Details");
    expect(calls.map((c) => c.url)).toContain("/api/access/admin/usage?userId=u1");
    const details = host.querySelector(".access-details")!;
    expect(details.textContent).toContain("1 euro of 5 euro used in total");
    expect(details.querySelector("li")!.textContent).toMatch(/^Suspended .*SystemSpam$/);

    const input = details.querySelector("input")!;
    for (const wrong of ["", "-1", "1.5"]) {
      input.value = wrong;
      await click("Save limit");
      expect(host.querySelector("[role=alert]")?.textContent).toBe("Enter a whole number, 0 or more.");
    }
    answers["/api/access/admin/limit"] = { status: 200, body: { ok: true } };
    input.value = "0";
    await click("Save limit");
    await click("Use the default");
    expect(calls.filter((c) => c.body).map((c) => c.body)).toEqual([
      { userId: "u1", quota: "spend", limit: 0 },
      { userId: "u1", quota: "spend", limit: null },
    ]);
  });
});

describe("AccessDashboard", () => {
  const dashboard = (
    <AccessProvider labels={{ periods: { day: "vandaag" } }}>
      <AccessDashboard actions={{ run: "Run a report" }} quotas={{ runs: { label: "Reports" } }} />
    </AccessProvider>
  );
  const text = (selector: string) => host.querySelector(selector)?.textContent;

  it.each([
    ["none", "This needs approval. You can ask for access."],
    ["pending", "Your request is waiting for approval."],
    ["rejected", "Your request was not approved."],
    ["suspended", "Your account is suspended."],
    ["revoked", "Your access was withdrawn."],
    ["approved", "Approved"],
  ])("shows a person who is %s", async (status, words) => {
    answers["/api/access/me"] = me(status, { allowed: false, reason: "unavailable" });
    answers["/api/access/usage"] = { status: 200, body: { quotas: [] } };
    await render(dashboard);
    expect(text(".access-status")).toBe(words);
    expect(host.querySelector("form") !== null).toBe(status === "none");
    expect(host.textContent).toContain("There are no limits on what you use.");
  });

  it("shows what is used up, and when it starts again", async () => {
    answers["/api/access/me"] = me("approved", { allowed: false, reason: "quota_exhausted" });
    const quotas = [{ name: "runs", period: "day", used: 3, limit: 3, resetsAt: "2031-05-21T00:00:00Z" }];
    answers["/api/access/usage"] = { status: 200, body: { quotas } };
    await render(dashboard);
    expect(text(".access-actions li")).toBe("Run a reportThe limit is reached.");
    expect(text(".access-quota")).toMatch(/^Reports3 of 3 used vandaagStarts again .*2031/);
    expect(host.querySelector("progress")!.value).toBe(3);
  });

  it("tells signed out from offline, and tries again", async () => {
    await render(dashboard);
    expect(text("[role=alert]")).toBe("Something went wrong. Try again.");
    answers["/api/access/me"] = { status: 200, body: { signedIn: false, status: "none", actions: {} } };
    await click("Try again");
    expect(host.textContent).toBe("Sign in to use this.");
    expect(calls.some((c) => c.url.endsWith("/usage"))).toBe(false);
  });

  it("keeps the status when only the usage fails", async () => {
    answers["/api/access/me"] = me("approved", { allowed: true });
    await render(dashboard);
    expect(text(".access-status")).toBe("Approved");
    expect(text("[role=alert]")).toBe("Something went wrong. Try again.");
    answers["/api/access/usage"] = { status: 200, body: { quotas: [] } };
    await click("Try again");
    expect(host.querySelector("[role=alert]")).toBeNull();
  });
});
