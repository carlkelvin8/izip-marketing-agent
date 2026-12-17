import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "server-only": "/tests/empty.ts",
      "@": new URL("./src", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1"),
    },
  },
  test: { include: ["tests/**/*.test.ts"], env: { AUTH_URL: "http://auth.test" } },
});
