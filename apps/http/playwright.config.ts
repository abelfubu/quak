import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  workers: 2,
  use: { baseURL: "http://127.0.0.1:1423", headless: true, trace: "retain-on-failure" },
  webServer: { command: "pnpm dev -- --force", url: "http://127.0.0.1:1423", reuseExistingServer: true, timeout: 30_000 },
});
