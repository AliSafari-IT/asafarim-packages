import { defineConfig, devices } from "@playwright/test";

/**
 * What jsdom cannot tell: layout, touch, zoom, real focus and passkeys. `pnpm test:browser` checks the demo of app-dock
 * (after `pnpm build`). `pnpm check:install` starts the example apps and runs their files against them, with E2E_URL.
 */
const example = process.env.E2E_URL;

export default defineConfig({
  testDir: "e2e",
  testMatch: example ? /next-.*\.spec\.ts/ : /app-dock\.spec\.ts/,
  outputDir: `test-results/${process.env.E2E_NAME ?? "app-dock"}`,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: example ?? "http://localhost:4106" },
  ...(example
    ? {}
    : {
        webServer: {
          command: "pnpm --filter app-dock-demo exec vite preview --port 4106 --strictPort",
          url: "http://localhost:4106",
        },
      }),
});
