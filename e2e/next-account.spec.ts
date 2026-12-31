/** The account example, installed from the packed packages. Run it with `pnpm check:install`. */
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { address, authenticator, codeFor, mails, register } from "./server.ts";

test("from registration to a deleted account", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await authenticator(context, page);
  const email = address("ada");
  const button = (name: string) => page.getByRole("button", { name, exact: true });

  await page.goto("/account/security");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Faccount%2Fsecurity$/);
  await page.locator(".app-auth-switch a").click();
  await expect(page).toHaveURL(/\/register\?returnTo=/);
  await page.locator("[type=email]").fill(email);
  await page.keyboard.press("Enter");
  await expect(page.locator(".app-auth-code")).toBeFocused();
  const code = await codeFor(email);
  await page.keyboard.type(code === "000000" ? "111111" : "000000");
  await page.keyboard.press("Enter");
  await expect(page.locator(".app-auth-error")).toBeVisible();
  await page.locator(".app-auth-code").fill(code);
  await page.keyboard.press("Enter");
  await button("Later").click();
  await expect(page).toHaveURL(/\/account\/security$/);

  // A passkey, then in with it.
  await button("Add a passkey").click();
  await expect(page.locator(".app-auth-passkeys .app-auth-item")).toHaveCount(1);
  await button("Sign out").click();
  await page.waitForURL(/\/login/);
  await button("Sign in with a passkey").click();
  await page.waitForURL("**/account");

  // The profile, and two tabs that change it.
  await page.goto("/account/profile");
  await page.locator("[name=displayName]").fill("Ada Lovelace");
  await page.locator("[name=website]").fill("nope");
  await button("Save changes").click();
  await expect(page.locator("[aria-invalid=true]")).toBeFocused();
  const tab = await context.newPage();
  await tab.goto("/account/profile");
  await tab.locator("[name=organization]").fill("Engines");
  await tab.getByRole("button", { name: "Save changes" }).click();
  await expect(tab.getByText("Your changes are saved")).toBeVisible();
  await tab.close();
  await page.locator("[name=website]").fill("https://app.example");
  await button("Save changes").click();
  await expect(page.getByText("changed somewhere else")).toBeVisible();
  await expect(page.locator("[name=organization]")).toHaveValue("Engines");
  await button("Save changes").click();
  await expect(page.getByText("Your changes are saved")).toBeVisible();

  // Another address, then the export and the end.
  const next = address("countess");
  await page.goto("/account/security");
  await page.locator("[name=new-email]").fill(next);
  await page.locator(".app-auth-change-email").getByRole("button", { name: "Send code" }).click();
  await page.locator(".app-auth-code").fill(await codeFor(next));
  await button("Change address").click();
  await expect(page.getByText(`You now sign in with ${next}`)).toBeVisible();
  await expect.poll(mails).toContain(`to ${email}:`);

  await page.goto("/account/privacy");
  const download = page.waitForEvent("download");
  await button("Download my data").click();
  const { data } = JSON.parse(readFileSync(await (await download).path(), "utf8")) as {
    data: { account: { email: string }; profile: { displayName: string } };
  };
  expect([data.account.email, data.profile.displayName]).toEqual([next, "Ada Lovelace"]);
  await button("Delete my account").click();
  await page.locator("[name=confirm-email]").fill(next);
  await button("Delete for good").click();
  await expect(page.getByText("Your account is deleted")).toBeVisible();
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  expect(errors).toEqual([]);
});

test("a passkey on another device, and ending that session from here", async ({ page, context, browser, baseURL }) => {
  const id = await authenticator(context, page);
  await register(page, address("grace"));
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await page.waitForURL("**/account");

  // The passkey as a synced one: the same credential in a second browser.
  const here = await context.newCDPSession(page);
  await here.send("WebAuthn.enable");
  const { credentials } = await here.send("WebAuthn.getCredentials", { authenticatorId: id });
  const elsewhere = await browser.newContext({ baseURL });
  const other = await elsewhere.newPage();
  const otherId = await authenticator(elsewhere, other);
  const there = await elsewhere.newCDPSession(other);
  await there.send("WebAuthn.enable");
  await there.send("WebAuthn.addCredential", {
    authenticatorId: otherId,
    credential: { ...credentials[0]!, signCount: 50 },
  });
  await other.goto("/login");
  await other.getByRole("button", { name: "Sign in with a passkey" }).click();
  await other.waitForURL("**/account");

  await page.goto("/account/security");
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByRole("button", { name: "End session" })).toHaveCount(0);
  await other.goto("/account");
  await expect(other).toHaveURL(/\/login/);
  await page.reload();
  await expect(page).toHaveURL(/\/account\/security$/);
  await elsewhere.close();
});
