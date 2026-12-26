// @vitest-environment jsdom
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccessProvider, ManageAccess, ProtectedAction } from "../src/react.tsx";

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
});
