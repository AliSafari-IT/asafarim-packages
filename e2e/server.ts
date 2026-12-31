import { readFileSync } from "node:fs";

import type { BrowserContext, Page } from "@playwright/test";

/** `scripts/check-install.mjs` starts the example app and says where its output goes: that is its mail. */
export async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 80; i++) {
    const codes = [...readFileSync(process.env.E2E_LOG!, "utf8").matchAll(/code for (\S+): (\d{6})/g)];
    const last = codes.filter(([, to]) => to === email).at(-1);
    if (last) return last[2]!;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no code for ${email}`);
}
export const mails = () => readFileSync(process.env.E2E_LOG!, "utf8");

let count = 0;
/** A new address each time: the limits count per address. */
export const address = (name: string) => `${name}.${Date.now()}.${process.pid}.${count++}@mail.example`;

/** A passkey device without a person: it says yes to everything. */
export async function authenticator(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const options = {
    protocol: "ctap2",
    transport: "internal",
    hasResidentKey: true,
    hasUserVerification: true,
    isUserVerified: true,
    automaticPresenceSimulation: true,
  } as const;
  return (await cdp.send("WebAuthn.addVirtualAuthenticator", { options })).authenticatorId;
}

export async function register(page: Page, email: string) {
  await page.goto("/register");
  await page.locator("[type=email]").fill(email);
  await page.keyboard.press("Enter");
  await page.locator(".app-auth-code").fill(await codeFor(email));
  await page.keyboard.press("Enter");
}
