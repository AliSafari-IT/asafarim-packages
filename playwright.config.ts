import { defineConfig, devices } from "@playwright/test";

/** What jsdom cannot tell: layout, touch, zoom and real focus. Needs `pnpm build` first. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  use: { ...devices["Desktop Chrome"] },
  projects: [
    {
      name: "app-dock",
      testMatch: "app-dock.spec.ts",
      use: { baseURL: "http://localhost:4106" },
    },
  ],
  webServer: {
    command: "pnpm --filter app-dock-demo exec vite preview --port 4106 --strictPort",
    url: "http://localhost:4106",
  },
});
