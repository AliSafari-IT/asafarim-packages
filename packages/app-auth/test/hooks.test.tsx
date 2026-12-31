// @vitest-environment jsdom
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AccountPage, SecurityPage } from "../src/pages.tsx";
import {
  AuthError,
  type UseSessions,
  useAccount,
  useActivity,
  usePasskeys,
  useSessions,
  type UsePasskeys,
} from "../src/react.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let answers: Record<string, (body: unknown) => Response>;
const at = "2026-12-05T12:00:00Z";
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  answers = {
    "/account": () =>
      Response.json({ email: "ada@example.com", createdAt: at, passkeys: 1, passkeyOnly: false, session: {} }),
    "/activity": () => Response.json({ activity: [{ type: "from.the.future", at }] }),
    "/sessions": () => Response.json({ sessions: [{ id: "a", lastSeenAt: at }] }),
    "/passkeys": () => Response.json({ passkeys: [{ id: "p", name: "Phone" }] }),
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) =>
    answers[url.replace("/own/auth", "").replace("/api/auth", "")]!(init.body && JSON.parse(String(init.body))),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = (node: ReactNode) => act(async () => root.render(node));

it("gives the data and its state, from the app's own path", async () => {
  function Own() {
    const all = [useAccount("/own/auth"), useActivity("/own/auth")] as const;
    return `${all[0].state} ${all[0].account?.email} ${all[1].activity?.length}`;
  }
  await render(<Own />);
  expect(host.textContent).toBe("ready ada@example.com 0");
});

it("changes something, then reads it again", async () => {
  let sessions!: UseSessions;
  let passkeys!: UsePasskeys;
  function Own() {
    sessions = useSessions();
    passkeys = usePasskeys();
    return null;
  }
  await render(<Own />);
  expect(sessions.sessions).toHaveLength(1);
  answers["/sessions/revoke"] = (body) => {
    expect(body).toEqual({ id: "a" });
    answers["/sessions"] = () => Response.json({ sessions: [] });
    return Response.json({ ok: true });
  };
  await act(() => sessions.end("a"));
  expect(sessions.sessions).toEqual([]);

  // A refusal is the caller's to show; the list stays.
  answers["/passkeys/delete"] = () => Response.json({ error: "fresh_required" }, { status: 403 });
  let refused: unknown;
  await act(() => passkeys.remove("p").catch((err: unknown) => void (refused = err)));
  expect(refused).toBeInstanceOf(AuthError);
  expect(refused).toMatchObject({ key: "fresh_required", status: 403 });
  expect(passkeys.passkeys).toHaveLength(1);

  // An ended session clears it.
  answers["/passkeys/rename"] = () => Response.json({ error: "signed_out" }, { status: 401 });
  await act(() => passkeys.rename("p", "Laptop").catch(() => undefined));
  expect([passkeys.state, passkeys.passkeys]).toEqual(["signed_out", null]);
});

it("hides the parts of the pages that an app switches off", async () => {
  const parts = () => ["passkeys", "sessions", "activity"].filter((p) => host.querySelector(`.app-auth-${p}`));
  await render(<SecurityPage appName="A" />);
  expect(parts()).toEqual(["passkeys", "sessions", "activity"]);
  await render(<SecurityPage appName="A" features={{ passkeys: false, sessions: false, activity: false }} />);
  expect(parts()).toEqual([]);
  expect(host.textContent).not.toContain("passkey");
  await render(<AccountPage appName="A" />);
  expect(host.textContent).toContain("ada@example.com");
});
