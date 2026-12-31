/** The access example, installed from the packed packages. Run it with `pnpm check:install`. */
import { type Browser, expect, test } from "@playwright/test";
import pg from "pg";

import { address, register } from "./server.ts";

async function join(browser: Browser, baseURL: string | undefined, email: string) {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await register(page, email);
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  return page;
}

test("from a request to approval, a used up limit, and suspension", async ({ browser, baseURL }) => {
  const [bossMail, annMail] = [address("boss"), address("ann")];
  const boss = await join(browser, baseURL, bossMail);
  const ann = await join(browser, baseURL, annMail);
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  await db.query(
    "INSERT INTO app_auth_grants (user_id, role, granted_by) SELECT id, 'admin', 'test' FROM app_auth_users WHERE email = $1",
    [bossMail],
  );
  await db.end();
  const row = boss.getByRole("row", { name: annMail }).first();

  // The menu and the dock hide the link; the address itself is refused too.
  await expect(ann.getByRole("link", { name: "Reports" })).toHaveCount(2);
  await expect(ann.getByRole("link", { name: "People" })).toHaveCount(0);
  expect((await ann.goto("/admin"))!.status()).toBe(404);

  await ann.goto("/access");
  await ann.locator("[name=message]").fill("For my thesis");
  await ann.getByRole("button", { name: "Ask for access" }).click();
  await expect(ann.locator("[data-status=pending]")).toBeVisible();

  await boss.goto("/");
  await boss.getByRole("navigation", { name: "Shortcuts" }).getByRole("link", { name: "People" }).click();
  await expect(row).toContainText("For my thesis");
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(boss.getByRole("status")).toHaveText(`${annMail}: Approved`);

  await ann.goto("/");
  const run = ann.getByRole("button", { name: "Run a report" });
  for (let i = 0; i < 3; i++) {
    const done = ann.waitForResponse("**/api/access/me");
    await run.click();
    await done;
  }
  await expect(ann.getByText("The limit is reached.")).toBeVisible();
  await ann.goto("/access");
  await expect(ann.getByText("3 of 3 used today")).toBeVisible();

  await boss.getByRole("combobox", { name: "Status" }).selectOption("approved");
  await row.getByRole("button", { name: "Details" }).click();
  await boss.getByRole("spinbutton", { name: "Limit: Reports" }).fill("5");
  await boss.getByRole("button", { name: "Save limit" }).click();
  await expect(boss.getByText("The limit is saved.")).toBeVisible();
  await ann.goto("/");
  await expect(run).toBeVisible();

  // Suspended while the page still shows the button.
  await row.getByRole("button", { name: "Suspend" }).click();
  await expect(boss.getByRole("status").first()).toHaveText(`${annMail}: Suspended`);
  await run.click();
  await expect(ann.getByText("Your account is suspended.")).toBeVisible();
});
