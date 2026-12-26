// @vitest-environment jsdom
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SignOut } from "../src/react.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const leave = vi.fn();

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  leave.mockReset();
  vi.stubGlobal(
    "window",
    new Proxy(window, { get: (w, k) => (k === "location" ? { assign: leave } : Reflect.get(w, k)) }),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function signOut(answer: () => Response) {
  vi.stubGlobal("fetch", async () => answer());
  await act(async () => root.render(<SignOut afterSignOut="/bye" />));
  await act(async () => host.querySelector("button")!.click());
}

it.each([
  [200, { ok: true }],
  [401, { error: "signed_out" }],
])("leaves the page when the session is over (%i)", async (status, body) => {
  await signOut(() => Response.json(body, { status }));
  expect(leave).toHaveBeenCalledWith("/bye");
});

it("says that the person is still signed in when signing out failed", async () => {
  await signOut(() => Response.json({ error: "unavailable" }, { status: 503 }));
  expect(leave).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("still signed in");
  expect(host.querySelector("button")!.disabled).toBe(false);
  await signOut(() => {
    throw new TypeError("offline");
  });
  expect(leave).not.toHaveBeenCalled();
});
