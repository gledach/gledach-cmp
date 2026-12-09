// Starts the real Worker for dashboard e2e tests: fresh local D1 (all migrations), random throwaway
// secrets generated per run (never written to disk), dev mail outbox enabled.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cwd = new URL("../packages/worker/", import.meta.url).pathname;
const state = mkdtempSync(join(tmpdir(), "gledach-cmp-e2e-"));
const wrangler = join(cwd, "node_modules/.bin/wrangler");
execFileSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, CI: "1" } });
const vars = {
  BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"),
  CONSENT_PEPPER: randomBytes(32).toString("base64url"),
  BETTER_AUTH_URL: `http://127.0.0.1:${process.env.E2E_WORKER_PORT || "8788"}`,
  MAIL_TRANSPORT: "dev-outbox",
  // All browser requests come from 127.0.0.1; the default (5/min) is covered by the Worker unit tests.
  AUTH_SIGNIN_LIMIT: "50",
};
const args = ["dev", "--port", process.env.E2E_WORKER_PORT || "8788", "--ip", "127.0.0.1", "--persist-to", state, "--show-interactive-dev-session=false"];
for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
const child = spawn(wrangler, args, { cwd, stdio: "inherit", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
const stop = () => child.kill("SIGTERM");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
