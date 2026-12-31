// @vitest-environment jsdom
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Passkeys, Register, SignIn, type UiLocale } from "../src/react.tsx";
import { T } from "../src/strings.ts";

const webauthn = vi.hoisted(() => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));
vi.mock("@simplewebauthn/browser", () => webauthn);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LOCALES = Object.keys(T) as UiLocale[];
let host: HTMLElement;
let root: Root;
const leave = vi.fn();

type Answer = { status?: number; body?: unknown } | Error | Promise<Response>;
/** The app's handlers: each route answers its queue, the last answer again and again. */
let routes: Record<string, Answer[]>;
let calls: { route: string; body: unknown }[];

beforeEach(() => {
  vi.useFakeTimers();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  leave.mockReset();
  routes = {};
  calls = [];
  webauthn.browserSupportsWebAuthn.mockReturnValue(true);
  const location = { assign: leave, pathname: "/account/security", search: "?tab=1" };
  vi.stubGlobal("window", new Proxy(window, { get: (w, k) => (k === "location" ? location : Reflect.get(w, k)) }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const route = url.replace("/api/auth", "");
    calls.push({ route, body: init?.body ? JSON.parse(String(init.body)) : null });
    const queue = routes[route] ?? [];
    const answer = queue.length > 1 ? queue.shift()! : queue[0];
    if (!answer) throw new Error(`no answer for ${route}`);
    if (answer instanceof Error) throw answer;
    if (answer instanceof Promise) return answer;
    return typeof answer.body === "string"
      ? new Response(answer.body, { status: answer.status ?? 200 })
      : Response.json(answer.body ?? {}, { status: answer.status ?? 200 });
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  webauthn.startAuthentication.mockReset();
  webauthn.startRegistration.mockReset();
});

const render = (node: ReactNode) => act(async () => root.render(node));
const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const button = (text: string) => {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent!.startsWith(text));
  if (!b) throw new Error(`no button "${text}" in: ${host.textContent}`);
  return b;
};
const click = (text: string) => act(async () => button(text).click());
const type = (selector: string, value: string) =>
  act(async () => {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = () =>
  act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const alert = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const codeField = () => host.querySelector<HTMLInputElement>(".app-auth-code");
const count = (route: string) => calls.filter((c) => c.route === route).length;

const sent = (resendAfter = 60): Answer => ({ status: 202, body: { ok: true, expiresIn: 600, resendAfter } });
const t = T.en;

async function askForCode(address = "a@example.com") {
  await type("[type=email]", address);
  await submit();
}

describe("the e-mail code form", () => {
  it.each(LOCALES)("counts down to the next code while the code can be entered (%s)", async (locale) => {
    const s = T[locale];
    routes["/email/start"] = [sent(60)];
    await render(<SignIn locale={locale} />);
    await askForCode(" A@example.com ");
    expect(host.textContent).toContain(s.sent);
    expect(host.querySelector(".app-auth-address")!.textContent).toBe(`${s.address} A@example.com`);
    expect(host.textContent).toContain(s.newestCode);
    expect(document.activeElement).toBe(codeField());
    expect(button(s.resendIn).textContent).toBe(`${s.resendIn} 1:00`);
    expect(button(s.resendIn).disabled).toBe(true);
    expect(button(s.verify).disabled).toBe(false);
    await pass(18_000);
    expect(button(s.resendIn).textContent).toBe(`${s.resendIn} 0:42`);
    // nothing that ticks is in a live region
    expect([...host.querySelectorAll("[role=status],[role=alert]")].some((e) => /\d:\d\d/.test(e.textContent!))).toBe(
      false,
    );
    await pass(42_000);
    await click(s.resend);
    expect(count("/email/start")).toBe(2);
    expect(button(s.resendIn).disabled).toBe(true);
  });

  it("honours a longer limit of the server, and drops the message when it is over", async () => {
    routes["/email/start"] = [sent(1), { status: 429, body: { error: "rate_limited", retryAfter: 3723 } }];
    await render(<SignIn />);
    await askForCode();
    await pass(1000);
    await click(t.resend);
    expect(alert()).toBe(t.errors.rate_limited);
    expect(button(t.resendIn).textContent).toBe(`${t.resendIn} 1:02:03`);
    expect(codeField()).not.toBeNull(); // the first code still works
    await pass(3_723_000);
    expect(alert()).toBeNull();
    expect(button(t.resend).disabled).toBe(false);
  });

  it("sends once for a double click", async () => {
    let answer!: (r: Response) => void;
    routes["/email/start"] = [new Promise<Response>((r) => (answer = r))];
    await render(<SignIn />);
    await type("[type=email]", "a@example.com");
    const form = host.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(count("/email/start")).toBe(1);
    await act(async () => answer(Response.json({ ok: true }, { status: 202 })));
    expect(codeField()).not.toBeNull();
  });

  it("lets another address go ahead during the countdown, and returns to the code of the same one", async () => {
    routes["/email/start"] = [sent(60)];
    await render(<SignIn />);
    await askForCode("typo@example.com");
    await click(t.otherAddress);
    expect(document.activeElement).toBe(host.querySelector("[type=email]"));
    await submit(); // the same address: its code still works, no second e-mail
    expect(codeField()).not.toBeNull();
    expect(count("/email/start")).toBe(1);
    await click(t.otherAddress);
    await askForCode("right@example.com");
    expect(count("/email/start")).toBe(2);
    expect(host.querySelector(".app-auth-address")!.textContent).toContain("right@example.com");
  });

  it("holds the first request back when the server says so, for that address only", async () => {
    routes["/email/start"] = [{ status: 429, body: { error: "rate_limited", retryAfter: 40 } }];
    await render(<SignIn />);
    await askForCode();
    expect(button(t.tryAgainIn).textContent).toBe(`${t.tryAgainIn} 0:40`);
    expect(button(t.tryAgainIn).disabled).toBe(true);
    await type("[type=email]", "b@example.com");
    expect(button(t.sendCode).disabled).toBe(false);
  });

  it.each(["expired", "used", "too_many", "no_pending_code"] as const)(
    "offers a new code instead of the field after %s",
    async (error) => {
      routes["/email/start"] = [sent(0)];
      routes["/email/verify"] = [{ status: 400, body: { error } }];
      await render(<SignIn />);
      await askForCode();
      await type(".app-auth-code", "123456");
      await submit();
      expect(alert()).toBe(t.errors[error]);
      expect(codeField()).toBeNull();
      await click(t.resend);
      expect(count("/email/start")).toBe(2);
      expect(document.activeElement).toBe(codeField());
      expect(codeField()!.value).toBe("");
    },
  );

  it("goes back to the field after a wrong code, then signs in to the local place asked for", async () => {
    routes["/email/start"] = [sent()];
    routes["/email/verify"] = [
      { status: 400, body: { error: "invalid_code", attemptsLeft: 4 } },
      { body: { user: { id: "1", email: "a@example.com" }, returnTo: "/runs?x=1" } },
    ];
    await render(<SignIn returnTo="/runs?x=1" />);
    await askForCode();
    await type(".app-auth-code", "111111");
    await submit();
    expect(alert()).toBe(t.errors.invalid_code);
    expect(codeField()!.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(codeField());
    await submit();
    expect(calls.at(-1)!.body).toEqual({ code: "111111", returnTo: "/runs?x=1" });
    expect(leave).toHaveBeenCalledWith("/runs?x=1");
  });

  it("does not take an answer that is not ours for a sign-in", async () => {
    routes["/email/start"] = [sent()];
    routes["/email/verify"] = [{ status: 200, body: "<html>proxy</html>" }];
    await render(<SignIn />);
    await askForCode();
    await submit();
    expect(alert()).toBe(t.errors.other);
    expect(leave).not.toHaveBeenCalled();
  });

  it("carries the place to return to between the two forms", async () => {
    const href = () => host.querySelector(".app-auth-switch a")!.getAttribute("href");
    await render(<SignIn returnTo="/runs?x=1" />);
    expect(href()).toBe("/register?returnTo=%2Fruns%3Fx%3D1");
    await render(<Register returnTo="/runs" signInHref="/in?a=1#form" />);
    expect(href()).toBe("/in?a=1&returnTo=%2Fruns#form");
    await render(<Register returnTo="//evil.example" />);
    expect(href()).toBe("/login");
  });

  it.each([
    ["NotAllowedError", "passkey_cancelled"],
    ["NotSupportedError", "passkey_unavailable"],
    ["SecurityError", "passkey_unavailable"],
    ["UnknownError", "passkey_failed"],
  ] as const)("tells a closed passkey prompt from one that can't work (%s)", async (name, key) => {
    routes["/passkey/login/options"] = [{ body: { options: {} } }];
    webauthn.startAuthentication.mockRejectedValue(Object.assign(new Error("x"), { name }));
    await render(<SignIn />);
    await click(t.usePasskey);
    expect(alert()).toBe(t.errors[key]);
    expect(button(t.usePasskey).disabled).toBe(false);
  });

  it("goes back to the passkey from setting one up, in passkey-only mode", async () => {
    routes["/session"] = [{ body: { user: null } }];
    await render(<SignIn passkeyOnly />);
    await click(t.setUpPasskey);
    expect(host.querySelector(".app-auth-switch")).toBeNull();
    await click(t.back);
    expect(button(t.usePasskey)).toBeTruthy();
  });
});

describe("the passkeys of an account", () => {
  const key = (name: string) => ({ id: name, name, createdAt: "2026-12-01T00:00:00Z", lastUsedAt: null });
  const list = (...names: string[]): Answer => ({ body: { passkeys: names.map(key) } });

  it.each(LOCALES)("says that it loads, then that there are none (%s)", async (locale) => {
    let answer!: (r: Response) => void;
    routes["/passkeys"] = [new Promise<Response>((r) => (answer = r))];
    await render(<Passkeys locale={locale} />);
    expect(host.querySelector("[role=status]")!.textContent).toBe(T[locale].loading);
    expect(host.textContent).not.toContain(T[locale].noPasskeys);
    await act(async () => answer(Response.json({ passkeys: [] })));
    expect(host.textContent).toContain(T[locale].noPasskeys);
    expect(host.querySelector("[role=status]")).toBeNull();
  });

  it.each<[string, Answer]>([
    ["no connection", new TypeError("offline")],
    ["an outage", { status: 503, body: { error: "unavailable" } }],
    ["a page that is not JSON", { body: "<html>" }],
    ["JSON of another shape", { body: { passkeys: [null] } }],
  ])("offers to try again after %s", async (_, failure) => {
    routes["/passkeys"] = [failure, list("Laptop")];
    await render(<Passkeys />);
    expect(alert()).toBe(t.errors.load_failed);
    expect(host.textContent).not.toContain(t.noPasskeys);
    await click(t.retry);
    expect(alert()).toBeNull();
    expect(host.textContent).toContain("Laptop");
  });

  it("asks to sign in when the session has ended, and comes back here", async () => {
    routes["/passkeys"] = [{ status: 401, body: { error: "signed_out" } }];
    await render(<Passkeys />);
    expect(alert()).toBe(t.errors.signed_out);
    expect(host.querySelector("a")!.getAttribute("href")).toBe("/login?returnTo=%2Faccount%2Fsecurity%3Ftab%3D1");
    expect(host.querySelector("button")).toBeNull();
  });

  it("does not let a late answer replace a newer one", async () => {
    let late!: (r: Response) => void;
    routes["/passkeys"] = [new Promise<Response>((r) => (late = r)), list("New")];
    routes["/other/passkeys"] = [list("New")];
    await render(<Passkeys />);
    await render(<Passkeys basePath="/other" />);
    expect(host.textContent).toContain("New");
    await act(async () => late(Response.json({ passkeys: [key("Old")] })));
    expect(host.textContent).toContain("New");
    expect(host.textContent).not.toContain("Old");
  });

  it("keeps the list when an action needs a recent sign-in", async () => {
    routes["/passkeys"] = [list("Laptop")];
    routes["/passkeys/delete"] = [{ status: 403, body: { error: "fresh_required" } }];
    await render(<Passkeys />);
    await click(t.remove);
    expect(alert()).toBe(t.errors.fresh_required);
    expect(host.textContent).toContain("Laptop");
    expect(host.querySelector("a.app-auth-signin-link")).not.toBeNull();
  });
});
