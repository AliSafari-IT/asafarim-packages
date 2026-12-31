// @vitest-environment jsdom
import { act, useState } from "react";
import { type Root, createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AndroidIcon, AppDock, type DockGroup, GlobeIcon, NetworkIcon, StarIcon, arrangeDock } from "../src/index.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const groups: DockGroup[] = [
  {
    id: "one",
    label: "First",
    icon: <NetworkIcon />,
    apps: [
      { id: "a", name: "Alpha", href: "https://a.example", icon: "/a.svg" },
      { id: "b", name: "Beta", href: "https://b.example", icon: <svg data-own="yes" /> },
    ],
  },
  { id: "none", label: "Nothing here", icon: <AndroidIcon />, apps: [] },
  {
    id: "two",
    label: "Second",
    icon: <GlobeIcon />,
    apps: [{ id: "c", name: "Gamma", href: "https://c.example", icon: "/c.svg" }],
  },
];

let host: HTMLElement;
let root: Root;
const render = (ui: React.ReactNode) => act(async () => root.render(ui));
const link = (name: string) => host.querySelector<HTMLElement>(`a[aria-label="${name}"]`)!;
const category = (name: string) => host.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!;
const scroller = () => host.querySelector<HTMLElement>(".app-dock__scroller")!;
const tip = () => host.querySelector(".app-dock__tip")?.textContent;
const chevrons = () => [...host.querySelectorAll(".app-dock__chevron")].map((b) => b.className.split("--")[1]);
const pointer = (target: Element, type: string, pointerType = "mouse") =>
  act(async () => {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    target.dispatchEvent(event);
  });
const key = (name: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  });
/** jsdom has no layout: 300 px of logos in a window of 100. */
const scrollTo = (top: number, content = 300) =>
  act(async () => {
    Object.defineProperties(scroller(), {
      clientHeight: { value: 100, configurable: true },
      scrollHeight: { value: content, configurable: true },
      scrollTop: { value: top, configurable: true },
    });
    scroller().dispatchEvent(new Event("scroll"));
  });

beforeEach(async () => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await render(<AppDock groups={groups} currentId="b" />);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("AppDock", () => {
  it("lists the apps by category as named links, and leaves out an empty category", () => {
    const lists = [...host.querySelectorAll("ul")];
    const names = lists.map((l) =>
      document.getElementById(l.getAttribute("aria-labelledby")!)!.getAttribute("aria-label"),
    );
    expect(names).toEqual(["First", "Second"]);
    expect(link("Alpha").getAttribute("href")).toBe("https://a.example");
    expect(link("Alpha").textContent).toBe("");
    expect(link("Alpha").querySelector("img")!.getAttribute("src")).toBe("/a.svg");
    expect(link("Beta").querySelector("svg[data-own]")).not.toBeNull();
    expect(link("Beta").getAttribute("aria-current")).toBe("true");
    expect(link("Alpha").hasAttribute("aria-current")).toBe(false);
  });

  it("renders its links on the server, and nothing without apps", () => {
    expect(renderToString(<AppDock groups={groups} />)).toContain('href="https://c.example"');
    expect(renderToString(<AppDock groups={[]} />)).toBe("");
  });

  it("shows the name on hover, outside the scrolling list, until the pointer leaves", async () => {
    await pointer(link("Alpha"), "pointerover");
    expect(tip()).toBe("Alpha");
    expect(scroller().querySelector(".app-dock__tip")).toBeNull();
    await pointer(host.querySelector(".app-dock__tip span")!, "pointerover");
    expect(tip()).toBe("Alpha");
    await pointer(scroller(), "pointerover");
    expect(tip()).toBeUndefined();
  });

  it("shows a category as an icon, with its name on hover and on a tap", async () => {
    expect(category("First").textContent).toBe("");
    expect(category("First").querySelector("svg")).not.toBeNull();
    await pointer(category("First"), "pointerover");
    expect(tip()).toBe("First");
    await pointer(category("Second"), "pointerover", "touch");
    expect(tip()).toBe("First");
    await act(async () => category("Second").click());
    expect(tip()).toBe("Second");
    await pointer(document.body, "pointerdown", "touch");
    expect(tip()).toBeUndefined();
  });

  it("closes the tooltip with Escape and shows none for a finger", async () => {
    await pointer(link("Alpha"), "pointerover");
    await key("Escape");
    expect(tip()).toBeUndefined();
    await pointer(link("Alpha"), "pointerover", "touch");
    expect(tip()).toBeUndefined();
  });

  it("shows a chevron only where there is more", async () => {
    await scrollTo(0, 100);
    expect(chevrons()).toEqual([]);
    await scrollTo(0);
    expect(chevrons()).toEqual(["down"]);
    await scrollTo(100);
    expect(chevrons()).toEqual(["up", "down"]);
    await scrollTo(199.5);
    expect(chevrons()).toEqual(["up"]);
  });

  it("scrolls smoothly with the chevrons, or at once when motion is unwanted", async () => {
    const scrollBy = vi.fn();
    scroller().scrollBy = scrollBy;
    await scrollTo(100);
    for (const matches of [false, true]) {
      vi.stubGlobal("matchMedia", () => ({ matches }));
      await act(async () => host.querySelector<HTMLElement>(".app-dock__chevron--up")!.click());
    }
    expect(scrollBy.mock.calls).toEqual([[{ top: -60, behavior: "smooth" }], [{ top: -60, behavior: "auto" }]]);
  });

  it("moves between the categories and links with the arrow keys, Home and End", async () => {
    const item = (name: string) => link(name) ?? category(name);
    await act(async () => link("Alpha").focus());
    for (const [name, to] of [
      ["ArrowDown", "Beta"],
      ["End", "Gamma"],
      ["ArrowDown", "Gamma"],
      ["ArrowUp", "Second"],
      ["ArrowUp", "Beta"],
      ["Home", "First"],
    ] as const) {
      await key(name);
      expect(document.activeElement).toBe(item(to));
    }
  });

  it("has a skip link to its own end", () => {
    const target = host.querySelector(".app-dock__skip")!.getAttribute("href")!.slice(1);
    expect(host.querySelector(".app-dock")!.lastElementChild!.id).toBe(target);
  });
});

describe("layouts", () => {
  it("writes the names out when expanded, without tooltips", async () => {
    await render(<AppDock groups={groups} layout="expanded" />);
    expect(link("Alpha").textContent).toBe("Alpha");
    expect(category("First")).toBeNull();
    const list = host.querySelector("ul")!;
    expect(document.getElementById(list.getAttribute("aria-labelledby")!)!.textContent).toBe("First");
    await pointer(link("Alpha"), "pointerover");
    expect(tip()).toBeUndefined();
    expect(host.querySelector(".app-dock__star")).toBeNull();
    await act(async () => link("Alpha").focus());
    await key("End");
    expect(document.activeElement).toBe(link("Gamma"));
  });

  it("keeps the tooltips when compact", async () => {
    await render(<AppDock groups={groups} layout="compact" />);
    expect(host.querySelector(".app-dock")!.getAttribute("data-layout")).toBe("compact");
    await pointer(link("Alpha"), "pointerover");
    expect(tip()).toBe("Alpha");
  });
});

describe("favorites", () => {
  function Dock() {
    const [favorites, setFavorites] = useState<string[]>([]);
    const shown = arrangeDock(groups, { favorites, favoritesGroup: { label: "Yours", icon: <StarIcon /> } });
    return <AppDock groups={shown} layout="expanded" favorites={favorites} onFavoritesChange={setFavorites} />;
  }
  const star = (name: string) => host.querySelector<HTMLElement>(`button[aria-label="Favorite: ${name}"]`)!;
  const lists = () => [...host.querySelectorAll("ul")].map((l) => l.textContent);

  it("moves an app to the front and back, and keeps the focus on its star", async () => {
    await render(<Dock />);
    expect(lists()).toEqual(["AlphaBeta", "Gamma"]);
    for (const name of ["Gamma", "Alpha"]) {
      await act(async () => {
        star(name).focus();
        star(name).click();
      });
      expect(document.activeElement).toBe(star(name));
      expect(star(name).getAttribute("aria-pressed")).toBe("true");
    }
    expect(lists()).toEqual(["GammaAlpha", "Beta"]);
    await act(async () => star("Gamma").click());
    expect(lists()).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});

describe("arrangeDock", () => {
  const ids = (list: DockGroup[]) => list.map((g) => [g.id, ...g.apps.map((a) => a.id)].join(" "));
  const favoritesGroup = { label: "Yours", icon: null };

  it("hides, orders and favors, and leaves the input alone", () => {
    const before = JSON.stringify(ids(groups));
    expect(ids(arrangeDock(groups, {}))).toEqual(ids(groups));
    expect(ids(arrangeDock(groups, { order: ["b"] }))).toEqual(["one b a", "none", "two c"]);
    expect(ids(arrangeDock(groups, { favorites: ["c"] }))).toEqual(ids(groups));
    expect(ids(arrangeDock(groups, { favorites: ["c", "gone", "a", "c"], favoritesGroup }))).toEqual([
      "favorites c a",
      "one b",
      "none",
      "two",
    ]);
    expect(JSON.stringify(ids(groups))).toBe(before);
  });

  it("does not bring a hidden app back as a favorite", () => {
    const shown = arrangeDock(groups, { show: (app) => app.id !== "a", favorites: ["a"], favoritesGroup });
    expect(ids(shown)).toEqual(["favorites", "one b", "none", "two c"]);
  });

  it("passes the app's own fields to show", () => {
    const own = [{ ...groups[2]!, apps: [{ ...groups[2]!.apps[0]!, action: "x" }] }];
    expect(ids(arrangeDock(own, { show: (app) => app.action !== "x" }))).toEqual(["two"]);
  });
});
