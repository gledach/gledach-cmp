import { defineConfig, devices } from "@playwright/test";

// The demo/test server uses 4173, or the next free port when 4173 is taken by another local project
// (override with DEMO_PORT). The chosen port is passed on to the tests and the demo server.
import { execFileSync } from "node:child_process";

function portFree(port: number): boolean {
  const probe = `const s=require("net").createServer();s.once("error",()=>process.exit(1));s.listen(${port},()=>s.close(()=>process.exit(0)))`;
  try {
    execFileSync(process.execPath, ["-e", probe], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
function pickPort(preferred: number): number {
  for (let p = preferred; p < preferred + 20; p++) if (portFree(p)) return p;
  throw new Error(`no free port near ${preferred}`);
}
const DEMO_PORT = process.env.DEMO_PORT ? Number(process.env.DEMO_PORT) : pickPort(4173);
process.env.DEMO_PORT = String(DEMO_PORT);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1, // tests share the demo server state
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${DEMO_PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `DEMO_PORT=${DEMO_PORT} node examples/demo/server.mjs`,
      url: `http://localhost:${DEMO_PORT}/v1/config/demo`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Real Worker + fresh local D1 for the dashboard tests (requires `pnpm build` first).
      command: "node e2e/start-worker.mjs",
      url: `http://127.0.0.1:${process.env.E2E_WORKER_PORT || 8788}/v1/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
