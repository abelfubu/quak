import { defineConfig, devices } from "@playwright/test";

/**
 * E2E layer: real Chromium against the Vite dev server with a mocked
 * Tauri IPC boundary (window.__TAURI_INTERNALS__.invoke).
 * See tests/e2e/README.md for scope.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  // *.e2e.ts so Vitest's default *.test.*/*.spec.* glob never picks these up.
  testMatch: "**/*.e2e.ts",
  // Monaco + monaco-vim + workers load lazily on first editor mount.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // Single worker: focus and keyboard tests fight over a real focused window.
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:1420",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
