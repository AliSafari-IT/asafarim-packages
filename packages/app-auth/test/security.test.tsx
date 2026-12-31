// @vitest-environment jsdom
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Activity, type SessionItem, Sessions, type UiLocale } from "../src/react.tsx";
import { S } from "../src/security-strings.ts";
import { T } from "../src/strings.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let open: SessionItem[];
let revoke: (body: { id?: string }) => Response;
let activity: () => Response;
const posts: string[] = [];

const session = (id: string, current = false): SessionItem => ({
  id,
  current,
  method: current ? "passkey" : "code",
  signedInAt: "2026-12-01T10:00:00Z",
  lastSeenAt: "2026-12-05T10:00:00Z",
  expiresAt: "2026-12-31T10:00:00Z",
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  posts.length = 0;
  open = [session("me", true), session("b"), session("c")];
  revoke = ({ id }) => {
    open = open.filter((s) => (id ? s.id !== id : s.current));
    return Response.json({ ok: true });
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    if (url.endsWith("/activity")) return activity();
    if (init.method !== "POST") return Response.json({ sessions: open });
    posts.push(url.replace("/api/auth", ""));
    return revoke(JSON.parse(String(init.body)));
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const items = () => [...host.querySelectorAll("li")];
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const alert = () => host.querySelector("[role=alert]")?.textContent;
const show = () => act(async () => root.render(<Sessions />));

it.each(Object.keys(S) as UiLocale[])("marks this session, which has no button (%s)", async (locale) => {
  await act(async () => root.render(<Sessions locale={locale} />));
  expect(items()[0]!.textContent).toContain(S[locale].current);
  expect(items().map((li) => li.querySelectorAll("button").length)).toEqual([0, 1, 1]);
  expect(host.textContent).not.toContain("{time}");
});

it("ends one, then offers no 'all others' for a single one", async () => {
  await show();
  await click(items()[1]!.querySelector("button")!);
  expect(posts).toEqual(["/sessions/revoke"]);
  expect(items()).toHaveLength(2);
  expect(host.querySelectorAll("button")).toHaveLength(1);
});

it("ends all others", async () => {
  await show();
  await click([...host.querySelectorAll("button")].at(-1)!);
  expect(posts).toEqual(["/sessions/revoke-others"]);
  expect(items()).toHaveLength(1);
});

it("says that a session may still be open when ending it is not confirmed", async () => {
  revoke = () => Response.json({ error: "unavailable" }, { status: 503 });
  await show();
  await click(items()[1]!.querySelector("button")!);
  expect(alert()).toBe(S.en.endFailed);
  expect(items()).toHaveLength(3);
});

it("takes a session that had ended already for ended", async () => {
  revoke = () => {
    open = [open[0]!];
    return Response.json({ error: "not_found" }, { status: 404 });
  };
  await show();
  await click(items()[1]!.querySelector("button")!);
  expect(alert()).toBeUndefined();
  expect(items()).toHaveLength(1);
});

it("shows nothing any more when this session was the one that ended", async () => {
  revoke = () => Response.json({ error: "signed_out" }, { status: 401 });
  await show();
  await click(items()[1]!.querySelector("button")!);
  expect(alert()).toBe(T.en.errors.signed_out);
  expect(items()).toHaveLength(0);
});

it("lists recent activity, and leaves out what it has no words for", async () => {
  activity = () =>
    Response.json({
      activity: [
        { type: "passkey_added", at: "2026-12-05T10:00:00Z" },
        { type: "from_the_future", at: "2026-12-05T10:00:00Z" },
      ],
    });
  await act(async () => root.render(<Activity />));
  expect(items()).toHaveLength(1);
  expect(items()[0]!.textContent).toContain(S.en.acts.passkey_added);
});
