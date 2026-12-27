// @vitest-environment jsdom
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AndroidIcon, AppDock, type DockGroup, GlobeIcon, NetworkIcon } from "../src/index.tsx";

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
