/** The account example with PASSKEY_ONLY=1: a code opens nothing but the setup of the first passkey. */
import { expect, test } from "@playwright/test";
import pg from "pg";

import { address, authenticator, codeFor } from "./server.ts";

test("sets up the first passkey, then signs in with it", async ({ page, context }) => {
  await authenticator(context, page);
  const email = address("staff");
  const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await db.connect();
  await db.query("INSERT INTO app_auth_users (email) VALUES ($1)", [email]);
  await db.end();

  await page.goto("/login");
  await expect(page.locator(".app-auth-switch")).toHaveCount(0);
  await page.getByText("No passkey on this device yet").click();
  await page.locator("[type=email]").fill(email);
  await page.keyboard.press("Enter");
  await page.locator(".app-auth-code").fill(await codeFor(email));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Add a passkey" })).toBeVisible();
  const status = (path: string) => page.evaluate(async (p) => (await fetch(p)).status, path);
  expect([await status("/api/auth/account"), await status("/api/auth/passkeys")]).toEqual([401, 401]);

  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Your passkey is added")).toBeVisible();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await page.waitForURL("**/account");
});
