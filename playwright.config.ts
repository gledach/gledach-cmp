import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1, // tests share the demo server state
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node examples/demo/server.mjs",
      url: "http://localhost:4173/v1/config/demo",
      reuseExistingServer: !process.env.CI,
    },
    {
      // Real Worker + fresh local D1 for the dashboard tests (requires `pnpm build` first).
      command: "node e2e/start-worker.mjs",
      url: "http://127.0.0.1:8788/v1/health",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
