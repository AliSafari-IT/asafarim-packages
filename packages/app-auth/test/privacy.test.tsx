// @vitest-environment jsdom
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { V } from "../src/privacy-strings.ts";
import { ChangeEmail, CloseAccount, ExportData } from "../src/react.tsx";
import { T } from "../src/strings.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let answers: Record<string, [number, unknown]>;
const posts: [string, unknown][] = [];
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  answers = {};
  posts.length = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const route = url.replace("/api/auth", "");
    posts.push([route, JSON.parse(String(init.body))]);
    const a = answers[route];
    if (!a) throw new TypeError("offline");
    return Response.json(a[1], { status: a[0] });
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const render = (node: ReactNode) => act(async () => root.render(node));
const click = (text: string) =>
  act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!.click());
const type = (value: string) =>
  act(async () => {
    const el = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const alert = () => host.querySelector("[role=alert]")?.textContent;
const v = V.en;

it("changes the address in two steps", async () => {
  const changed = vi.fn();
  answers["/email/change/start"] = [202, { ok: true }];
  answers["/email/change/verify"] = [400, { error: "invalid_code" }];
  await render(<ChangeEmail email="old@example.com" onChanged={changed} />);
  await type("New@example.com");
  await click(v.sendCode);
  expect(document.activeElement).toBe(host.querySelector(".app-auth-code"));
  await type("111111");
  await click(v.finish);
  expect(alert()).toBe(T.en.errors.invalid_code);
  answers["/email/change/verify"] = [200, { ok: true, email: "new@example.com" }];
  await click(v.finish);
  expect(host.querySelector("[role=status]")!.textContent).toContain("new@example.com");
  expect(changed).toHaveBeenCalledWith("new@example.com");
});

it("asks for a recent check the way the app signs people in", async () => {
  answers["/email/change/start"] = [403, { error: "fresh_required" }];
  await render(<ChangeEmail email="old@example.com" />);
  await type("new@example.com");
  await click(v.sendCode);
  expect(host.querySelector("a")!.getAttribute("href")).toMatch(/^\/login/);
  await render(<ChangeEmail email="old@example.com" passkeyOnly />);
  expect(host.querySelector("a")).toBeNull();
  expect(host.textContent).toContain(T.en.confirmPasskey);
});

it("says which parts of an export are missing", async () => {
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  const click1 = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  answers["/account/export"] = [200, { data: {}, incomplete: ["orders"] }];
  await render(<ExportData parts={[{ name: "orders", label: { en: "Your orders" } }]} />);
  await click(v.exportButton);
  expect(click1).toHaveBeenCalledOnce();
  expect(alert()).toContain("Your orders");
  delete answers["/account/export"];
  await click(v.exportButton);
  expect(click1).toHaveBeenCalledOnce();
  expect(alert()).toBe(T.en.errors.unavailable);
});

it("deletes only after the address is typed, and shows each outcome", async () => {
  await render(<CloseAccount email="a@example.com" parts={[{ name: "orders", label: "Your orders" }]} />);
  expect(host.textContent).toContain("Your orders");
  expect(host.querySelector("input")).toBeNull();
  await click(v.closeStart);
  expect(posts).toEqual([]);
  await type("a@example.com");
  answers["/account/close"] = [409, { error: "close_blocked", reasons: [{ name: "team", reason: "Only admin" }] }];
  await click(v.closeButton);
  expect(alert()).toContain("Only admin");
  answers["/account/close"] = [503, { error: "close_incomplete", done: [], failed: [{ name: "x", label: "Files" }] }];
  await click(v.closeButton);
  expect(alert()).toContain("Files");
  expect(alert()).not.toContain("Only admin");
  answers["/account/close"] = [200, { ok: true, done: [{ name: "orders", label: "o", kept: "Invoices" }] }];
  await click(v.closeButton);
  expect(posts.at(-1)).toEqual(["/account/close", { confirm: "a@example.com" }]);
  expect(host.textContent).toContain(v.closed);
  expect(host.textContent).toContain("Invoices");
});
