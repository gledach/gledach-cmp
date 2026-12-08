/** Integration: real headless Chromium against examples/demo (third-party requests stubbed). */
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildDeclaration } from "../src/declaration";
import { scan, type ScanReport } from "../src/scan";

const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}`;
let server: ChildProcess;

beforeAll(async () => {
  server = spawn(process.execPath, [new URL("../../../examples/demo/server.mjs", import.meta.url).pathname], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/v1/config/demo`)).ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("demo server did not start");
});
afterAll(() => {
  server?.kill();
});

describe("scanner against the demo site", () => {
  let good: ScanReport;
  it("finds no violations on the compliant demo (sitemap + links), and inventories what loads after consent", async () => {
    good = await scan({ url: `${BASE}/`, stubThirdParty: true, waitMs: 600, maxPages: 5 });
    expect(good.pages.sort()).toEqual([`${BASE}/`, `${BASE}/imprint.html`, `${BASE}/privacy.html`]);
    expect(good.acceptMethod).toBe("gledachCMP.acceptAll()");
    expect(good.violations).toEqual([]);
    const names = good.items.map((i) => `${i.type}:${i.name}:${i.beforeConsent ? "before" : "after"}`);
    expect(names).toContain("cookie:_fa_id:after");
    expect(names).toContain("cookie:gledach_consent:after");
    expect(names).toContain("request:www.youtube-nocookie.com:after");
    expect(good.items.every((i) => !i.beforeConsent)).toBe(true);
    const decl = buildDeclaration(good);
    expect(decl.services.map((s) => s.id)).toEqual(["website-first-party", "youtube-privacy-enhanced-mode"]);
  }, 60_000);

  it("flags cookies and requests set before consent on the violation fixture", async () => {
    const bad = await scan({ url: `${BASE}/bad.html`, stubThirdParty: true, waitMs: 400, maxPages: 1 });
    expect(bad.violations.map((v) => `${v.type}:${v.name}:${v.category}`).sort()).toEqual(["cookie:_ga:statistics", "request:fonts.googleapis.com:preferences"]);
    expect(bad.warnings.map((w) => w.name)).toEqual(["mystery_pref"]);
  }, 60_000);
});
