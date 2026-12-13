import { defineConfig } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  testDir: path.join(dir, "tests/e2e"),
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  timeout: 60_000,
  use: { baseURL: "http://127.0.0.1:1421", headless: true, viewport: { width: 1440, height: 900 } },
  webServer: {
    command: "pnpm dev --host 127.0.0.1 --port 1421 --strictPort",
    url: "http://127.0.0.1:1421",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
