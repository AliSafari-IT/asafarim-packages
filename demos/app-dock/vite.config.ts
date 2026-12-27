import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const manifest = new URL("../../packages/app-dock/package.json", import.meta.url);

export default defineConfig({
  plugins: [react()],
  // A relative base works on GitHub Pages and locally.
  base: "./",
  server: { port: 3006 },
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(manifest, "utf8")).version) },
});
