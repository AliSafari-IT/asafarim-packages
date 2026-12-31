import { defineConfig } from "vitest/config";

export default defineConfig({
  // The examples are tested against the sources, so that no build is needed first.
  resolve: {
    alias: [
      {
        find: /^@asafarim\/(access-control|app-auth|app-dock)\/([a-z]+)$/,
        replacement: `${import.meta.dirname}/packages/$1/src/$2`,
      },
      {
        find: /^@asafarim\/(access-control|app-auth|app-dock)$/,
        replacement: `${import.meta.dirname}/packages/$1/src/index`,
      },
    ],
  },
  test: { include: ["{packages,examples}/*/test/**/*.test.{ts,tsx}"] },
});
