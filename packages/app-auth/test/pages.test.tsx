// @vitest-environment jsdom
import { type ReactNode, act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  AccountPage,
  PrivacyPage,
  RegisterPage,
  SecurityPage,
  SignInHelpPage,
  SignInPage,
  initials,
} from "../src/pages.tsx";
import { P } from "../src/page-strings.ts";
import { T, type UiLocale } from "../src/strings.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let answers: Record<string, () => Response>;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  answers = {};
  vi.stubGlobal("fetch", async (url: string) => {
    const answer = answers[url.replace("/api/auth", "")];
    if (!answer) throw new TypeError("offline");
    return answer();
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = (node: ReactNode) => act(async () => root.render(node));
const links = () => [...host.querySelectorAll("a")].map((a) => a.getAttribute("href"));

const account = (patch: object = {}) => ({
  email: "ada.lovelace@example.com",
  createdAt: "2026-03-05T12:00:00Z",
  passkeys: 1,
  passkeyOnly: false,
  session: { method: "passkey", signedInAt: "2026-12-05T12:00:00Z", expiresAt: "2027-01-04T12:00:00Z" },
  ...patch,
});

it.each(Object.keys(P) as UiLocale[])("shows every page in %s", async (locale) => {
  answers["/account"] = () => Response.json(account());
  answers["/passkeys"] = () => Response.json({ passkeys: [] });
  for (const Page of [SignInPage, RegisterPage, SignInHelpPage, AccountPage, SecurityPage, PrivacyPage]) {
    await render(<Page appName="Example $& App" locale={locale} />);
    expect(host.querySelector("h1")!.textContent).toBeTruthy();
    expect(host.textContent).not.toContain("{app}");
    expect(host.querySelector(".app-auth-page")!.getAttribute("lang")).toBe(locale);
  }
  await render(<SignInPage appName="Example $& App" locale={locale} />);
  expect(host.querySelector("h1")!.textContent).toContain("Example $& App");
});

it("offers no registration where there is none", async () => {
  await render(<SignInPage appName="A" signup={false} helpHref={null} />);
  expect(links()).toEqual(["/"]);
  await render(<RegisterPage appName="A" passkeyOnly />);
  expect(host.querySelector("h1")!.textContent).toBe("Sign in to A");
});

it("sends lost passkeys to an administrator only in passkey-only mode", async () => {
  await render(<SignInHelpPage appName="A" returnTo="/runs" />);
  expect(host.textContent).toContain(P.en.lostPasskeySteps[0]);
  expect(links()).toContain("/login?returnTo=%2Fruns");
  await render(<SignInHelpPage appName="A" passkeyOnly support={<p>Call the desk</p>} />);
  expect(host.textContent).not.toContain(P.en.lostPasskeySteps[0]);
  expect(host.textContent).toContain("ask an administrator of A");
  expect(host.textContent).toContain("Call the desk");
});

it("shows nothing of an account without a session", async () => {
  answers["/account"] = () => Response.json({ error: "signed_out" }, { status: 401 });
  await render(<SecurityPage appName="A" />);
  expect(host.querySelector("[role=alert]")!.textContent).toBe(T.en.errors.signed_out);
  expect(host.querySelector(".app-auth-passkeys")).toBeNull();
  expect(links()).toContain("/login");
});

it("tries again when the account could not be loaded", async () => {
  await render(<AccountPage appName="A" />);
  expect(host.querySelector("[role=alert]")!.textContent).toBe(P.en.failed);
  answers["/account"] = () => Response.json(account());
  await act(async () => host.querySelector<HTMLButtonElement>(".app-auth-retry")!.click());
  expect(host.textContent).toContain("ada.lovelace@example.com");
  expect(host.textContent).toContain("March 5, 2026");
});

it("suggests a second passkey to who has one", async () => {
  answers["/passkeys"] = () => Response.json({ passkeys: [] });
  for (const [passkeys, tip] of [
    [0, P.en.noPasskeyTip],
    [1, P.en.onePasskeyTip],
  ] as const) {
    answers["/account"] = () => Response.json(account({ passkeys }));
    await render(<SecurityPage key={passkeys} appName="A" />);
    expect(host.textContent).toContain(tip);
  }
});

it.each([
  ["ada.lovelace@example.com", "AL"],
  ["ada@example.com", "A"],
  ["Émile Zola", "ÉZ"],
  ["Jan van den Berg", "JB"],
  ["", "?"],
])("initials of %s: %s", (name, expected) => expect(initials(name)).toBe(expected));
