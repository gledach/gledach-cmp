import { expect, test, type Page, type BrowserContext } from "@playwright/test";

type ServerState = { policyVersion: string; hits: Array<{ t: string }>; consents: Array<Record<string, unknown>>; requests: string[] };

const state = async (page: Page): Promise<ServerState> => (await page.request.get("/__test/state")).json();
const banner = (page: Page) => page.locator("#gledach-cmp").locator('[role="dialog"]');
const btn = (page: Page, action: string) => page.locator("#gledach-cmp").locator(`[data-action="${action}"]`);
const fab = (page: Page) => page.locator("#gledach-cmp").locator(".fab");
const ytRequests: string[] = [];

async function cookieNames(ctx: BrowserContext): Promise<string[]> {
  return (await ctx.cookies()).map((c) => c.name);
}
async function dataLayer(page: Page): Promise<unknown[][]> {
  return page.evaluate(() => ((window as unknown as { dataLayer: IArguments[] }).dataLayer || []).map((a) => Array.from(a)));
}

test.beforeEach(async ({ page, context }) => {
  await page.request.get("/__test/reset");
  ytRequests.length = 0;
  // Never hit the real YouTube: record and fulfil locally.
  await context.route(/youtube(-nocookie)?\.com/, (route) => {
    ytRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>video</p>" });
  });
});

test("nothing fires before consent and Consent Mode defaults to denied", async ({ page, context }) => {
  await page.goto("/");
  await expect(banner(page)).toBeVisible();
  await page.waitForTimeout(500);
  const s = await state(page);
  expect(s.hits).toHaveLength(0);
  expect(s.requests).not.toContain("/fake-tracker.js");
  expect(ytRequests).toHaveLength(0);
  const names = await cookieNames(context);
  expect(names.filter((n) => n !== "gledach_consent")).toEqual([]);
  expect(names).not.toContain("gledach_consent"); // nothing stored before a decision
  const dl = await dataLayer(page);
  expect(dl[0]).toEqual([
    "consent", "default",
    expect.objectContaining({ ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", wait_for_update: 500 }),
  ]);
  expect(dl.some((e) => e[0] === "js" || e[0] === "config")).toBe(false);
  expect(await page.evaluate(() => (window as unknown as { __gaLoaded?: boolean }).__gaLoaded)).toBeUndefined();
});

test("first layer: German texts, reject and accept with equal prominence, links reachable", async ({ page }) => {
  await page.goto("/");
  const reject = btn(page, "reject-all");
  const accept = btn(page, "accept-all");
  await expect(reject).toHaveText("Alle ablehnen");
  await expect(accept).toHaveText("Alle akzeptieren");
  const style = (l: typeof reject) => l.evaluate((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { bg: cs.backgroundColor, color: cs.color, fs: cs.fontSize, fw: cs.fontWeight, border: cs.borderTopWidth, h: Math.round(r.height), w: Math.round(r.width) };
  });
  expect(await style(reject)).toEqual(await style(accept));
  await expect(page.locator("#gledach-cmp").getByRole("link", { name: "Datenschutzerklärung" })).toBeVisible();
  await expect(page.locator("#gledach-cmp").getByRole("link", { name: "Impressum" })).toBeVisible();
  await expect(banner(page)).toContainText("außerhalb der EU");
});

test("Escape does not dismiss a first-time banner, focus is trapped", async ({ page }) => {
  await page.goto("/");
  await expect(btn(page, "reject-all")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(banner(page)).toBeVisible();
  for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
  const inside = await page.evaluate(() => document.activeElement?.id === "gledach-cmp");
  expect(inside).toBe(true);
});

test("Reject all keeps everything blocked, also on the next page view", async ({ page, context }) => {
  await page.goto("/");
  await btn(page, "reject-all").click();
  await expect(banner(page)).toBeHidden();
  await expect(fab(page)).toBeVisible();
  await page.reload();
  await expect(banner(page)).toBeHidden();
  await page.waitForTimeout(500);
  const s = await state(page);
  expect(s.hits).toHaveLength(0);
  expect(s.requests).not.toContain("/fake-tracker.js");
  expect(ytRequests).toHaveLength(0);
  expect((await cookieNames(context)).filter((n) => n !== "gledach_consent")).toEqual([]);
  expect(s.consents).toHaveLength(1);
  expect(s.consents[0]).toMatchObject({ siteId: "demo", method: "reject_all", choices: { necessary: true, statistics: false, marketing: false, preferences: false }, gpc: false });
  await expect(page.locator("[data-gledach-placeholder=youtube]")).toBeVisible();
});

test("Accept all fires trackers and updates Consent Mode before the Google tag runs", async ({ page, context }) => {
  await page.goto("/");
  await btn(page, "accept-all").click();
  await expect.poll(async () => (await state(page)).hits.map((h) => h.t).sort()).toEqual(["analytics", "pixel"]);
  expect(await cookieNames(context)).toEqual(expect.arrayContaining(["gledach_consent", "_fa_id", "_fp_id", "_fa_srv"]));
  await expect.poll(() => ytRequests.length).toBeGreaterThan(0);
  const dl = await dataLayer(page);
  const upd = dl.findIndex((e) => e[0] === "consent" && e[1] === "update");
  const js = dl.findIndex((e) => e[0] === "js");
  expect(upd).toBeGreaterThan(0);
  expect(js).toBeGreaterThan(upd);
  expect(dl[upd]![2]).toMatchObject({ ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" });
  const s = await state(page);
  expect(s.consents[0]).toMatchObject({ method: "accept_all", choices: { statistics: true, marketing: true }, policyVersion: "1" });
  expect(String(s.consents[0]!.consentId)).toMatch(/^[0-9a-f-]{36}$/);
});

test("Granular choice: statistics only", async ({ page }) => {
  await page.goto("/");
  await btn(page, "settings").click();
  const boxes = page.locator("#gledach-cmp").locator("input[data-category]");
  await expect(boxes).toHaveCount(4);
  for (const c of ["preferences", "statistics", "marketing"]) await expect(page.locator("#gledach-cmp").locator(`input[data-category=${c}]`)).not.toBeChecked();
  await expect(page.locator("#gledach-cmp").locator("input[data-category=necessary]")).toBeDisabled();
  await page.locator("#gledach-cmp").getByLabel("Statistik").check();
  await btn(page, "save").click();
  await expect.poll(async () => (await state(page)).hits.map((h) => h.t)).toEqual(["analytics"]);
  await page.waitForTimeout(300);
  expect((await state(page)).hits.map((h) => h.t)).toEqual(["analytics"]);
  expect(ytRequests).toHaveLength(0);
});

test.describe("Global Privacy Control", () => {
  test.beforeEach(async ({ context }) => {
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true }));
  });
  test("GPC is shown and keeps marketing off even on Accept all", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#gledach-cmp").locator("[data-gpc]")).toBeVisible();
    await btn(page, "accept-all").click();
    await expect.poll(async () => (await state(page)).hits.map((h) => h.t)).toEqual(["analytics"]);
    await page.waitForTimeout(300);
    const s = await state(page);
    expect(s.hits.map((h) => h.t)).toEqual(["analytics"]);
    expect(ytRequests).toHaveLength(0);
    expect(s.consents[0]).toMatchObject({ gpc: true, choices: { statistics: true, marketing: false } });
    const dl = await dataLayer(page);
    expect(dl.find((e) => e[1] === "update")![2]).toMatchObject({ ad_storage: "denied", ad_user_data: "denied", analytics_storage: "granted" });
  });
});

test("Reopen and withdraw: as easy as consent; cookies removed and trackers stop", async ({ page, context }) => {
  await page.goto("/");
  await btn(page, "accept-all").click();
  await expect.poll(async () => (await state(page)).hits.length).toBe(2);
  await fab(page).click();
  await expect(banner(page)).toBeVisible();
  await Promise.all([page.waitForEvent("load"), btn(page, "reject-all").click()]);
  await expect(banner(page)).toBeHidden();
  await page.waitForTimeout(500);
  const s = await state(page);
  expect(s.hits).toHaveLength(2); // no new hits after withdrawal + reload
  const names = await cookieNames(context);
  expect(names).not.toContain("_fa_id");
  expect(names).not.toContain("_fp_id");
  expect(s.consents.map((c) => c.method)).toEqual(["accept_all", "reject_all"]);
  expect(s.consents[0]!.consentId).toBe(s.consents[1]!.consentId);
  // JS API works on any page, e.g. from the privacy policy.
  await page.goto("/privacy.html");
  await page.getByRole("button", { name: "Einwilligung ändern oder widerrufen" }).click();
  await expect(banner(page)).toBeVisible();
});

test("Policy version bump re-asks consent and blocks until a new choice", async ({ page }) => {
  await page.goto("/");
  await btn(page, "accept-all").click();
  await expect.poll(async () => (await state(page)).hits.length).toBe(2);
  await page.request.get("/__test/policy?v=2");
  await page.request.get("/__test/reset?policy=2");
  await page.reload();
  await expect(banner(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect((await state(page)).hits).toHaveLength(0);
  await btn(page, "reject-all").click();
  const s = await state(page);
  expect(s.consents.at(-1)).toMatchObject({ policyVersion: "2", method: "reject_all" });
});

test("Per-embed consent loads only that YouTube video", async ({ page }) => {
  await page.goto("/");
  await btn(page, "reject-all").click();
  const ph = page.locator("[data-gledach-placeholder=youtube]");
  await expect(ph).toContainText("YouTube");
  await ph.getByRole("button", { name: "Inhalt laden" }).click();
  await expect.poll(() => ytRequests.length).toBe(1);
  await expect(page.locator("iframe[title='Demo video']")).toHaveAttribute("src", /youtube-nocookie/);
  await page.waitForTimeout(300);
  expect((await state(page)).hits).toHaveLength(0); // pixel (marketing) still blocked
});

test("English UI is chosen for lang=en pages via override", async ({ page }) => {
  await page.route("**/", async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace('<html lang="de">', '<html lang="en">');
    await route.fulfill({ response: res, body: html });
  });
  await page.goto("/");
  await expect(btn(page, "accept-all")).toHaveText("Accept all");
  await expect(btn(page, "reject-all")).toHaveText("Reject all");
});
