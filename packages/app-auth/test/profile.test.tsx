// @vitest-environment jsdom
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { R } from "../src/profile-strings.ts";
import { Avatar, type ProfileData, ProfileForm, type UiLocale } from "../src/react.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
let get: () => Response | Promise<Response>;
let save: (body: { revision: number; changes: Record<string, unknown> }) => Response | Promise<Response>;
const saves: unknown[] = [];

const data = (patch: Partial<ProfileData["profile"]> = {}, revision = 1): ProfileData => ({
  profile: {
    displayName: "Ada",
    locale: null,
    timeZone: "Europe/Brussels",
    avatar: null,
    public: false,
    fields: { bio: null, site: null, news: false, look: null },
    ...patch,
  },
  revision,
  form: {
    locales: ["en", "nl"],
    avatars: [{ ref: "fox", url: "/fox.svg", label: "Fox" }],
    allowPublic: true,
    fields: [
      {
        name: "bio",
        type: "longtext",
        label: { en: "About you", nl: "Over jou" },
        group: "profile",
        public: true,
        max: 20,
        options: null,
      },
      { name: "site", type: "url", label: "Website", group: "profile", public: false, max: 500, options: null },
      { name: "news", type: "boolean", label: "News", group: "preferences", public: false, max: null, options: null },
      {
        name: "look",
        type: "choice",
        label: "Look",
        group: "preferences",
        public: false,
        max: null,
        options: [{ value: "dark", label: "Dark" }],
      },
    ],
  },
});

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  saves.length = 0;
  get = () => Response.json(data());
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit = {}) => {
    if (init.method !== "POST") return get();
    const body = JSON.parse(String(init.body));
    saves.push(body);
    return save(body);
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const field = (name: string) => host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) =>
  act(async () => {
    const el = field(name);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent!.startsWith(text));
const submit = () => act(async () => button(R.en.save)!.click());
const alert = () => host.querySelector("[role=alert]")?.textContent;
const show = (locale: UiLocale = "en") =>
  act(async () => root.render(<ProfileForm locale={locale} account="ada@example.com" />));

it.each(Object.keys(R) as UiLocale[])("shows the form in %s, with a label for every field", async (locale) => {
  await show(locale);
  expect(host.textContent).toContain(R[locale].displayName);
  expect(host.textContent).toContain(locale === "nl" ? "Over jou" : "About you");
  for (const el of host.querySelectorAll<HTMLInputElement>("input, select, textarea"))
    expect(el.labels!.length, el.name).toBeGreaterThan(0);
  expect(button(R[locale].save)!.disabled).toBe(true);
});

it("leaves out the picture and the preferences that an app switches off", async () => {
  const form = (o: object) => act(async () => root.render(<ProfileForm {...o} />));
  await form({ avatar: false });
  expect(host.querySelector(".app-auth-avatars")).toBeNull();
  expect(field("timeZone")).not.toBeNull();
  await form({ preferences: false });
  expect(host.querySelector(".app-auth-avatars")).not.toBeNull();
  expect([field("timeZone"), field("locale")]).toEqual([null, null]);
  expect(host.textContent).not.toContain(R.en.preferences);
});

it("sends only what changed, and says that it is saved", async () => {
  save = ({ changes }) => Response.json(data({ displayName: changes.displayName as string }, 2));
  await show();
  await type("displayName", "Ada L.");
  await type("bio", "x");
  await type("bio", ""); // back to empty: not a change
  await submit();
  expect(saves).toEqual([{ revision: 1, changes: { displayName: "Ada L." } }]);
  expect(host.querySelector("[role=status]")!.textContent).toBe(R.en.saved);
  expect(button(R.en.save)!.disabled).toBe(true);
  await type("displayName", "Ada M.");
  expect(host.querySelector("[role=status]")).toBeNull();
  await submit();
  expect(saves[1]).toMatchObject({ revision: 2 });
});

it("undoes edits", async () => {
  await show();
  await type("displayName", "Oops");
  await act(async () => button(R.en.cancel)!.click());
  expect(field("displayName").value).toBe("Ada");
  expect(button(R.en.cancel)).toBeUndefined();
});

it.each<[string, () => Response, string]>([
  [
    "no connection",
    () => {
      throw new TypeError("offline");
    },
    R.en.saveFailed,
  ],
  ["an outage", () => Response.json({ error: "unavailable" }, { status: 503 }), R.en.saveFailed],
  ["the end of the session", () => Response.json({ error: "signed_out" }, { status: 401 }), R.en.signedOut],
])("keeps the edits through %s", async (_, answer, message) => {
  save = answer;
  await show();
  await type("displayName", "Kept");
  await submit();
  expect(alert()).toBe(message);
  expect(field("displayName").value).toBe("Kept");
  save = () => Response.json(data({ displayName: "Kept" }, 2));
  await submit();
  expect(alert()).toBeUndefined();
});

it("points at the fields that were refused", async () => {
  save = () =>
    Response.json({ error: "invalid_profile", fields: { bio: "too_long", site: "invalid" } }, { status: 400 });
  await show();
  await type("bio", "x".repeat(21));
  await type("site", "example");
  await submit();
  expect(alert()).toBe(R.en.check);
  expect(document.activeElement).toBe(field("bio"));
  const says = (name: string) => document.getElementById(field(name).getAttribute("aria-describedby")!)!.textContent;
  expect(says("bio")).toBe("At most 20 characters.");
  expect(says("site")).toBe(R.en.invalid_url);
  await type("bio", "short");
  expect(field("bio").getAttribute("aria-invalid")).toBeNull();
  expect(field("site").getAttribute("aria-invalid")).toBe("true");
});

it("keeps edits next to a change from another tab, and saves on top of it", async () => {
  save = () =>
    Response.json({ error: "profile_conflict", ...data({ displayName: "Tab", locale: "nl" }, 5) }, { status: 409 });
  await show();
  await type("displayName", "Mine");
  await submit();
  expect(alert()).toBe(R.en.conflict);
  expect(field("displayName").value).toBe("Mine");
  expect(field("locale").value).toBe("nl"); // not edited here: the newer one
  save = () => Response.json(data({ displayName: "Mine", locale: "nl" }, 6));
  await submit();
  expect(saves[1]).toEqual({ revision: 5, changes: { displayName: "Mine" } });
});

it("keeps what was typed while a save was on its way", async () => {
  let answer!: (r: Response) => void;
  save = () => new Promise((r) => (answer = r));
  await show();
  await type("displayName", "One");
  await submit();
  await type("displayName", "Two");
  await act(async () => answer(Response.json(data({ displayName: "One" }, 2))));
  expect(field("displayName").value).toBe("Two");
  expect(button(R.en.save)!.disabled).toBe(false);
});

it("offers to try again when the profile could not be loaded", async () => {
  get = () => Response.json({ error: "unavailable" }, { status: 503 });
  await show();
  expect(alert()).toBe(R.en.loadFailed);
  get = () => Response.json(data());
  await act(async () => host.querySelector<HTMLButtonElement>(".app-auth-retry")!.click());
  expect(field("displayName").value).toBe("Ada");
});

it("falls back to initials when a picture is missing", async () => {
  await act(async () => root.render(<Avatar name="Ada Lovelace" url="/gone.png" />));
  await act(async () => host.querySelector("img")!.dispatchEvent(new Event("error")));
  expect(host.textContent).toBe("AL");
});
