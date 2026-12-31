import { type Page, devices, expect, test } from "@playwright/test";

const dock = (page: Page) => page.getByRole("navigation", { name: "Example apps" });
const tip = (page: Page) => page.locator(".app-dock__tip");
/** Nothing may stick out of the window. */
async function inside(page: Page, selector: string) {
  const box = (await page.locator(selector).boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
}

test("keyboard: skip link, arrow keys, tooltip on focus, and Escape", async ({ page }) => {
  await page.goto("/");
  await page.locator(".nav button").focus();
  await page.keyboard.press("Tab");
  await expect(dock(page).getByText("Skip the apps")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dock(page).getByRole("button", { name: "Workspace" })).toBeFocused();
  await expect(tip(page)).toHaveText("Workspace");
  await page.keyboard.press("End");
  const last = dock(page).getByRole("link", { name: "Garden" });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(tip(page)).toHaveText("Garden");
  await page.keyboard.press("Escape");
  await expect(tip(page)).toHaveCount(0);
  await expect(last).toBeFocused();
  const outline = await last.evaluate((e) => getComputedStyle(e).outlineStyle);
  expect(outline).toBe("solid");

  // The skip link leaves the dock behind.
  await dock(page).getByText("Skip the apps").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.querySelector(".app-dock")!.contains(document.activeElement))).toBe(false);
});

test("wheel: the dock scrolls, the page stays, and the tooltip follows or closes", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 420 });
  await page.goto("/");
  await dock(page).getByRole("link", { name: "Notes" }).hover();
  await expect(tip(page)).toHaveText("Notes");
  await page.mouse.wheel(0, 5000);
  await expect(page.locator(".app-dock__chevron--up")).toBeVisible();
  await expect(page.locator(".app-dock__chevron--down")).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(tip(page).filter({ hasText: "Notes" })).toHaveCount(0);
});

// 200 % and 400 % zoom of a 1280 × 800 window leave this many CSS pixels.
for (const [zoom, width, height] of [
  ["200 %", 640, 400],
  ["400 %", 320, 200],
] as const)
  test(`viewport edges at ${zoom} zoom`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    // The demo may hide the dock on a phone; here it has to fit.
    await page.addStyleTag({ content: ".app-dock { display: block !important; }" });
    const first = dock(page).getByRole("button", { name: "Workspace" });
    await first.evaluate((e) => e.setAttribute("aria-label", "A very long name for a category of apps ".repeat(2)));
    await page.locator(".app-dock__category").first().click();
    await inside(page, ".app-dock__tip span");
    for (const name of ["Weather", "Garden"]) {
      await dock(page).getByRole("link", { name }).focus();
      await expect(dock(page).getByRole("link", { name })).toBeInViewport({ ratio: 1 });
    }
  });

test("expanded: names, stars with the keyboard, and focus that stays", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Layout" }).selectOption("expanded");
  await expect(dock(page).getByText("Android apps")).toBeVisible();
  const star = dock(page).getByRole("button", { name: "Favorite: Shop" });
  await star.focus();
  await page.keyboard.press("Space");
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await expect(star).toBeFocused();
  await expect(dock(page).getByRole("list", { name: "Favorites" }).getByRole("link")).toHaveText(["Shop"]);
  const over = await dock(page).evaluate((e) => {
    const box = e.querySelector(".app-dock__scroller")!;
    return box.scrollWidth - box.clientWidth;
  });
  expect(over).toBe(0);
});

test.describe("touch", () => {
  const { viewport, userAgent, hasTouch, isMobile, deviceScaleFactor } = devices["iPad Mini"];
  test.use({ viewport, userAgent, hasTouch, isMobile, deviceScaleFactor });

  test("a tap names a category, a tap elsewhere closes it, and a logo opens its app", async ({ page }) => {
    await page.goto("/");
    await dock(page).getByRole("button", { name: "Websites" }).tap();
    await expect(tip(page)).toHaveText("Websites");
    await page.getByRole("heading", { level: 1 }).tap();
    await expect(tip(page)).toHaveCount(0);
    for (const layout of ["compact", "normal"]) {
      await page.getByRole("combobox", { name: "Layout" }).selectOption(layout);
      const box = (await dock(page).getByRole("link", { name: "Tasks" }).boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(layout === "compact" ? 24 : 44);
    }
    await dock(page).getByRole("link", { name: "Tasks" }).tap();
    await expect(page).toHaveURL(/#tasks$/);
  });
});
