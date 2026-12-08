import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1, // tests share the demo server state
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node examples/demo/server.mjs",
    url: "http://localhost:4173/v1/config/demo",
    reuseExistingServer: !process.env.CI,
  },
});
