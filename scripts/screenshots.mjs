#!/usr/bin/env node
// `pnpm screenshots` – reproducible README screenshots (docs/screenshots/*.png).
//
// Starts, on free local ports, (1) the neutral example site examples/showcase and (2) the real Worker
// (wrangler dev) with a fresh local D1 and throwaway random secrets. Seeds demo data through the public
// and admin APIs only: account owner@example.com (fake), organization "gledach Demo", site "Café Lindenhof",
// ~240 pseudonymous consent decisions spread over the last 30 days. Then captures crisp PNGs with Playwright
// (deviceScaleFactor 2) and optimises them (oxipng / pngquant if installed, otherwise Pillow palette PNG).
// Nothing is deployed and no Cloudflare account is used.
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = new URL("../", import.meta.url).pathname;
const outDir = join(root, "docs/screenshots");
const workerDir = join(root, "packages/worker");
const wrangler = join(workerDir, "node_modules/.bin/wrangler");

const OWNER = { name: "Demo Owner", email: "owner@example.com", password: "demo-password-long-enough" };
const ORG = "gledach Demo";
const SITE = { id: "cafe-lindenhof", name: "Café Lindenhof" };
// Fixed pseudonymous demo consent ID whose history (accept → later change of mind) is shown with the proof export.
const PROOF_ID = "5b1e7c2a-3d4f-4e6a-9b8c-7d6e5f4a3b2c";

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const DSF = 2;

const UA = {
  chrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  firefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  safari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
};

const children = [];
function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on("error", rej);
  });
}
async function waitFor(url, ms = 90_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timeout waiting for ${url}`);
}
function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"], ...opts });
}

// Deterministic PRNG so every run produces the same demo statistics.
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Remove the keyboard focus ring (the banner focuses its first button when it opens). */
async function blurFocus(page) {
  await page.evaluate(() => {
    const deep = (root) => {
      const a = root.activeElement;
      if (a?.shadowRoot?.activeElement) deep(a.shadowRoot);
      a?.blur?.();
    };
    deep(document);
  });
}

async function main() {
  if (process.env.SKIP_BUILD !== "1") run("pnpm", ["build"], { cwd: root });
  mkdirSync(outDir, { recursive: true });

  const sitePort = Number(process.env.SHOWCASE_PORT) || (await freePort());
  const workerPort = Number(process.env.WORKER_PORT) || (await freePort());
  const SITE_ORIGIN = `http://localhost:${sitePort}`;
  const W = `http://127.0.0.1:${workerPort}`;

  const state = mkdtempSync(join(tmpdir(), "gledach-cmp-shots-"));
  run(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", state], { cwd: workerDir, env: { ...process.env, CI: "1" } });
  const vars = {
    BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"),
    CONSENT_PEPPER: randomBytes(32).toString("base64url"),
    BETTER_AUTH_URL: W,
    MAIL_TRANSPORT: "dev-outbox",
  };
  const wArgs = ["dev", "--port", String(workerPort), "--ip", "127.0.0.1", "--persist-to", state, "--show-interactive-dev-session=false"];
  for (const [k, v] of Object.entries(vars)) wArgs.push("--var", `${k}:${v}`);
  children.push(spawn(wrangler, wArgs, { cwd: workerDir, stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, detached: true }));
  children.push(spawn(process.execPath, [join(root, "examples/showcase/server.mjs")], { stdio: "ignore", env: { ...process.env, PORT: String(sitePort), API: W }, detached: true }));
  await Promise.all([waitFor(`${W}/v1/health`), waitFor(`${SITE_ORIGIN}/`)]);

  const browser = await chromium.launch();
  try {
    const admin = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: DSF, locale: "en-GB", timezoneId: "Europe/Berlin" });
    const dash = await admin.newPage();

    // ---- seed: account, organization, site -------------------------------------------------------
    await dash.goto(`${W}/admin/#/signup`);
    await dash.getByLabel("Name").fill(OWNER.name);
    await dash.getByLabel("E-mail").fill(OWNER.email);
    await dash.getByLabel("Password").fill(OWNER.password);
    await dash.getByRole("button", { name: "Create account" }).click();
    await dash.getByTestId("verify-sent").waitFor();
    const outbox = await (await dash.request.get(`${W}/admin/api/dev/outbox?to=${encodeURIComponent(OWNER.email)}`)).json();
    await dash.goto(outbox.messages.find((m) => m.kind === "verify-email").url);
    await dash.getByLabel("Organization name").fill(ORG);
    await dash.getByRole("button", { name: "Create organization" }).click();
    await dash.getByRole("heading", { name: "Sites" }).waitFor();
    const me = await (await dash.request.get(`${W}/admin/api/me`)).json();
    const orgId = me.organizations[0].id;
    const api = `${W}/admin/api/orgs/${orgId}/sites`;
    const jsonHeaders = { "Content-Type": "application/json", Origin: W };

    const config = {
      privacyUrl: "/datenschutz",
      imprintUrl: "/impressum",
      services: [
        { id: "matomo", name: "Matomo", category: "statistics", provider: "Café Lindenhof (selbst gehostet)", cookies: ["_pk_id*", "_pk_ses*"], duration: "13 Monate" },
        { id: "youtube", name: "YouTube", category: "marketing", provider: "Google Ireland Ltd.", thirdCountry: true },
        { id: "google-maps", name: "Google Maps", category: "marketing", provider: "Google Ireland Ltd.", thirdCountry: true },
      ],
      theme: { primary: "#2f5d50" },
    };
    const created = await dash.request.post(api, { headers: jsonHeaders, data: { ...SITE, allowedOrigins: [SITE_ORIGIN, `http://127.0.0.1:${sitePort}`], config } });
    if (created.status() !== 201) throw new Error(`create site: ${created.status()} ${await created.text()}`);

    // ---- seed: consent decisions ------------------------------------------------------------------
    const rnd = mulberry32(20261209);
    const now = Date.now();
    const day = 86_400_000;
    const families = ["chrome", "chrome", "chrome", "safari", "safari", "firefox", "edge"];
    const post = async (body, ua) => {
      const r = await fetch(`${W}/v1/consent`, {
        method: "POST",
        headers: { "Content-Type": "text/plain", Origin: SITE_ORIGIN, "User-Agent": ua },
        body: JSON.stringify({ siteId: SITE.id, bannerVersion: "0.1.0", configVersion: "1", policyVersion: "1", gpc: false, ...body }),
      });
      if (!r.ok) throw new Error(`consent: ${r.status} ${await r.text()}`);
    };
    const N = 236;
    for (let i = 0; i < N; i++) {
      const x = rnd();
      const method = x < 0.54 ? "accept_all" : x < 0.83 ? "reject_all" : "custom";
      const all = method === "accept_all";
      const choices = {
        necessary: true,
        preferences: all || (method === "custom" && rnd() < 0.45),
        statistics: all || (method === "custom" && rnd() < 0.7),
        marketing: all || (method === "custom" && rnd() < 0.25),
      };
      await post({ consentId: randomUUID(), method, choices, gpc: rnd() < 0.06 }, UA[families[Math.floor(rnd() * families.length)]]);
    }
    // One visitor: accepts everything, comes back three weeks later and withdraws marketing.
    const none = { necessary: true, preferences: false, statistics: false, marketing: false };
    await post({ consentId: PROOF_ID, method: "accept_all", choices: { necessary: true, preferences: true, statistics: true, marketing: true } }, UA.chrome);
    await post({ consentId: PROOF_ID, method: "custom", choices: { necessary: true, preferences: true, statistics: true, marketing: false } }, UA.chrome);

    // Spread the timestamps over the last 30 days (the API always stores "now"); demo data only, local D1.
    const dbDir = join(state, "v3/d1/miniflare-D1DatabaseObject");
    const db = readdirSync(dbDir).map((f) => join(dbDir, f)).find((f) => f.endsWith(".sqlite") && !f.endsWith("metadata.sqlite"));
    const iso = (t) => new Date(t).toISOString();
        // receipt ids in insertion order
    const ids = JSON.parse(execFileSync("python3", ["-c", "import sqlite3,sys,json;c=sqlite3.connect(sys.argv[1]);print(json.dumps([r[0] for r in c.execute('select receipt_id from consent_log order by id')]))", db]).toString());
    const stamps = [];
    for (let i = 0; i < N; i++) stamps.push(now - Math.floor(rnd() * 30 * day) - Math.floor(rnd() * 3_600_000 * 10));
    stamps.push(now - 24 * day - 5 * 3_600_000); // proof: accept
    stamps.push(now - 2 * day - 3 * 3_600_000); // proof: custom change
    execFileSync("python3", [join(root, "scripts/spread-demo-timestamps.py"), db, JSON.stringify(ids.map((id, i) => [id, iso(stamps[i])]))]);

    // ---- banner screenshots -----------------------------------------------------------------------
    const shots = [];
    const shot = async (page, name, opts = {}) => {
      await blurFocus(page);
      await page.waitForTimeout(250);
      const file = join(outDir, name);
      await page.screenshot({ path: file, ...opts });
      shots.push(file);
    };
    const bannerCtx = (extra = {}) => browser.newContext({ viewport: DESKTOP, deviceScaleFactor: DSF, locale: "de-DE", userAgent: UA.chrome, ...extra });

    {
      const c = await bannerCtx();
      const p = await c.newPage();
      await p.goto(`${SITE_ORIGIN}/`);
      await p.locator("#gledach-cmp [role=dialog]").waitFor();
      await shot(p, "banner-de.png");
      await p.locator("#gledach-cmp").getByRole("button", { name: "Einstellungen" }).click();
      await p.locator("#gledach-cmp input[data-category=statistics]").waitFor();
      await shot(p, "banner-settings.png");
      await c.close();
    }
    {
      const c = await bannerCtx({ locale: "en-GB" });
      const p = await c.newPage();
      await p.goto(`${SITE_ORIGIN}/?lang=en`);
      await p.locator("#gledach-cmp").getByRole("button", { name: "Accept all" }).waitFor();
      await shot(p, "banner-en.png");
      await c.close();
    }
    {
      const c = await bannerCtx();
      const p = await c.newPage();
      await p.goto(`${SITE_ORIGIN}/`);
      await p.locator("#gledach-cmp").getByRole("button", { name: "Alle ablehnen" }).click();
      const ph = p.locator("[data-gledach-placeholder=youtube]");
      await ph.waitFor();
      await p.evaluate(() => {
        const top = document.querySelector(".embeds").getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, top - 150);
      });
      await shot(p, "embed-placeholder.png");
      await c.close();
    }
    {
      const c = await bannerCtx();
      await c.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true }));
      const p = await c.newPage();
      await p.goto(`${SITE_ORIGIN}/`);
      await p.locator("#gledach-cmp [data-gpc]").waitFor();
      await shot(p, "banner-gpc.png");
      await c.close();
    }
    {
      const c = await bannerCtx({ viewport: MOBILE, isMobile: true, hasTouch: true });
      const p = await c.newPage();
      await p.goto(`${SITE_ORIGIN}/`);
      await p.locator("#gledach-cmp [role=dialog]").waitFor();
      await shot(p, "banner-mobile.png");
      await c.close();
    }

    // ---- dashboard screenshots --------------------------------------------------------------------
    {
      const c = await browser.newContext({ viewport: DESKTOP, deviceScaleFactor: DSF, locale: "en-GB", timezoneId: "Europe/Berlin" });
      const p = await c.newPage();
      await p.goto(`${W}/admin/`);
      await p.getByRole("heading", { name: "Sign in" }).waitFor();
      await p.getByLabel("E-mail").fill(OWNER.email);
      await shot(p, "dashboard-login.png");
      await c.close();
    }
    await dash.goto(`${W}/admin/#/sites/${SITE.id}/theme`);
    const frame = dash.frameLocator('[data-testid="preview"]');
    await frame.locator("#gledach-cmp [role=dialog]").waitFor();
    await dash.waitForTimeout(800);
    await blurFocus(dash);
    await dash.screenshot({ path: join(outDir, "dashboard-editor.png"), fullPage: true });
    shots.push(join(outDir, "dashboard-editor.png"));

    await dash.goto(`${W}/admin/#/sites/${SITE.id}/banner`);
    await dash.locator('input[name="de.title"]').waitFor();
    await dash.screenshot({ path: join(outDir, "dashboard-texts.png"), fullPage: true });
    shots.push(join(outDir, "dashboard-texts.png"));

    await dash.goto(`${W}/admin/#/sites/${SITE.id}/log`);
    await dash.getByLabel(/Consent ID/).fill(PROOF_ID);
    await dash.getByRole("button", { name: "Search" }).click();
    await dash.getByTestId("export-json").waitFor();
    await shot(dash, "dashboard-consent-log.png");

    await dash.goto(`${W}/admin/#/sites/${SITE.id}/stats`);
    await dash.getByTestId("stats").waitFor();
    await shot(dash, "dashboard-stats.png");
  } finally {
    await browser.close();
  }

  optimise(outDir);
  for (const f of readdirSync(outDir).filter((f) => f.endsWith(".png")).sort()) {
    console.log(`${join(outDir, f)}  ${(statSync(join(outDir, f)).size / 1024).toFixed(0)} KB`);
  }
  rmSync(state, { recursive: true, force: true });
}

function has(bin) {
  return spawnSync("sh", ["-c", `command -v ${bin}`], { stdio: "ignore" }).status === 0;
}
function optimise(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith(".png")).map((f) => join(dir, f));
  if (has("pngquant")) spawnSync("pngquant", ["--quality", "80-98", "--speed", "1", "--strip", "--force", "--ext", ".png", ...files], { stdio: "ignore" });
  if (has("oxipng")) spawnSync("oxipng", ["-o", "4", "--strip", "safe", "-q", ...files], { stdio: "ignore" });
  if (!has("pngquant") && !has("oxipng")) {
    // Pillow fallback: 256-colour palette PNG without dithering (flat UI colours stay crisp).
    const py = `
import sys
from PIL import Image
for f in sys.argv[1:]:
    im = Image.open(f).convert("RGB")
    im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(f, optimize=True)`;
    execFileSync("python3", ["-c", py, ...files]);
  }
}

function stop() {
  for (const c of children) {
    try {
      process.kill(-c.pid, "SIGTERM");
    } catch {}
  }
}
process.on("SIGINT", () => {
  stop();
  process.exit(130);
});
main()
  .then(() => stop())
  .catch((e) => {
    console.error(e);
    stop();
    process.exit(1);
  });
