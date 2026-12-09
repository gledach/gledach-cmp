import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { totp } from "./totp";

/**
 * Dashboard e2e against the REAL Worker (wrangler dev, fresh local D1 – see e2e/start-worker.mjs) and the
 * demo page examples/demo/live.html (localhost:4173) that loads banner + config from that Worker.
 * Different hosts (127.0.0.1 vs localhost) → dashboard and website have separate cookie jars, like production.
 */
const W = "http://127.0.0.1:8788";
const DEMO_PORT = Number(process.env.DEMO_PORT || 4173);
const LIVE = `http://localhost:${DEMO_PORT}/live.html`;
const PASSWORD = "e2e-password-long-enough";
const OWNER = `owner-${Date.now()}@e2e.test`;

test.describe.configure({ mode: "serial" });

async function verifyLink(request: APIRequestContext, email: string, kind = "verify-email"): Promise<string> {
  let url = "";
  await expect(async () => {
    const r = await request.get(`${W}/admin/api/dev/outbox?to=${encodeURIComponent(email)}`);
    const m = ((await r.json()) as { messages: Array<{ kind: string; url: string }> }).messages.find((x) => x.kind === kind);
    expect(m).toBeTruthy();
    url = m!.url;
  }).toPass({ timeout: 5000 });
  return url;
}

async function signUp(page: Page, email: string, name: string) {
  await page.goto(`${W}/admin/#/signup`);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByTestId("verify-sent")).toBeVisible();
  await page.goto(await verifyLink(page.request, email)); // auto sign-in after verification → /admin/
}

async function signIn(page: Page, email: string, expectSession = true) {
  await page.goto(`${W}/admin/#/login`);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (expectSession) await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

const bannerTitle = (page: Page) => page.locator("#gledach-cmp").locator("h2");

test("unauthenticated users only see the login; admin API returns 401", async ({ page }) => {
  await page.goto(`${W}/admin/`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect((await page.request.get(`${W}/admin/api/me`)).status()).toBe(401);
  await signIn(page, "nobody@e2e.test", false);
  await expect(page.getByRole("alert")).toBeVisible();
});

test("sign up → verify e-mail → create organization → create site", async ({ page }) => {
  await signUp(page, OWNER, "Owner E2E");
  await expect(page.getByRole("heading", { name: "Create your organization" })).toBeVisible();
  await page.getByLabel("Organization name").fill("gledach E2E");
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: "Sites" })).toBeVisible();
  await page.getByTestId("new-site").click();
  const form = page.getByTestId("new-site-form");
  await form.getByLabel("Name").fill("E2E Shop");
  await form.getByLabel("Site ID").fill("e2e-site");
  await form.getByLabel("Allowed origins").fill(`http://localhost:${DEMO_PORT}`);
  await form.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: "E2E Shop" })).toBeVisible();
  await expect(page.getByTestId("snippet")).toContainText('data-site-id="e2e-site"');
});

test("edit texts → publish → live banner shows them; policy bump makes the banner ask again", async ({ page, context }) => {
  await signIn(page, OWNER);
  await page.goto(`${W}/admin/#/sites/e2e-site/banner`);
  await page.locator('input[name="de.title"]').fill("Wir respektieren deine Privatsphäre (E2E)");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("unpublished")).toBeVisible();

  // Draft is not live yet.
  const live = await context.newPage();
  await live.goto(LIVE);
  await expect(bannerTitle(live)).not.toHaveText(/E2E/);

  await page.goto(`${W}/admin/#/sites/e2e-site/publish`);
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-msg")).toContainText("Published config v2 (policy v1)");

  await live.reload();
  await expect(bannerTitle(live)).toHaveText("Wir respektieren deine Privatsphäre (E2E)");
  await live.locator("#gledach-cmp").getByRole("button", { name: "Alle akzeptieren" }).click();
  await expect(live.locator("#gledach-cmp [role=dialog]")).toBeHidden();
  await live.reload();
  await expect(live.locator("#gledach-cmp [role=dialog]")).toBeHidden();

  // Policy bump → re-consent.
  await page.getByLabel(/New policy version/).check();
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-msg")).toContainText("(policy v2)");
  await live.reload();
  await expect(live.locator("#gledach-cmp [role=dialog]")).toBeVisible();
  await expect(bannerTitle(live)).toHaveText("Wir respektieren deine Privatsphäre (E2E)");
  await live.locator("#gledach-cmp").getByRole("button", { name: "Alle ablehnen" }).click();

  // Consent log shows both decisions; proof export for this visitor's consent ID.
  const consentId = await live.evaluate(() => (window as unknown as { gledachCMP: { getConsent(): { id: string } } }).gledachCMP.getConsent().id);
  await page.goto(`${W}/admin/#/sites/e2e-site/log`);
  await expect(page.getByTestId("log")).toContainText("accept all");
  await expect(page.getByTestId("log")).toContainText("reject all");
  await page.getByLabel(/Consent ID/).fill(consentId);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByTestId("log").locator("tbody tr")).toHaveCount(2);
  const href = await page.getByTestId("export-json").getAttribute("href");
  const proof = await (await page.request.get(W + href)).json();
  expect(proof.consentId).toBe(consentId);
  expect(proof.records.map((r: { method: string; policy_version: string }) => `${r.method}@${r.policy_version}`)).toEqual(["accept_all@1", "reject_all@2"]);
  expect(proof.configSnapshots.length).toBe(2);

  await page.goto(`${W}/admin/#/sites/e2e-site/stats`);
  await expect(page.getByTestId("stats")).toContainText("50%");
});

test("theme editor shows a live preview of the draft", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto(`${W}/admin/#/sites/e2e-site/theme`);
  await page.locator('input[name="theme.primary"]').fill("#0a7d4f");
  const frame = page.frameLocator('[data-testid="preview"]');
  await expect(frame.locator("#gledach-cmp [role=dialog]")).toBeVisible();
  await expect
    .poll(async () => frame.locator("#gledach-cmp .btn").first().evaluate((b) => getComputedStyle(b).backgroundColor))
    .toBe("rgb(10, 125, 79)");
});

test("RBAC: an invited viewer can read but not edit, also at the API level", async ({ page, browser }) => {
  await signIn(page, OWNER);
  await page.goto(`${W}/admin/#/members`);
  const viewer = `viewer-${Date.now()}@e2e.test`;
  await page.locator('input[name="inviteEmail"]').fill(viewer);
  await page.locator('select[name="inviteRole"]').selectOption("viewer");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`${viewer} (viewer)`)).toBeVisible();
  const invite = await verifyLink(page.request, viewer, "invitation");

  const ctx = await browser.newContext();
  const v = await ctx.newPage();
  await signUp(v, viewer, "Viewer");
  await v.goto(invite.replace(/^https?:\/\/[^/]+/, W));
  await v.getByRole("button", { name: "Accept invitation" }).click();
  await expect(v.getByRole("heading", { name: "Sites" })).toBeVisible();
  await v.getByRole("link", { name: "E2E Shop" }).click();
  await expect(v.locator('input[name="name"]')).toBeDisabled();
  await v.goto(`${W}/admin/#/sites/e2e-site/publish`);
  await expect(v.getByText("Your role cannot publish.")).toBeVisible();
  const me = await (await v.request.get(`${W}/admin/api/me`)).json();
  const orgId = me.organizations[0].id;
  expect(me.organizations[0].role).toBe("viewer");
  const put = await v.request.put(`${W}/admin/api/orgs/${orgId}/sites/e2e-site`, { data: { name: "hacked" }, headers: { Origin: W } });
  expect(put.status()).toBe(403);
  const pub = await v.request.post(`${W}/admin/api/orgs/${orgId}/sites/e2e-site/publish`, { data: { reconsent: true }, headers: { Origin: W } });
  expect(pub.status()).toBe(403);
  await ctx.close();
});

test("optional TOTP 2FA: enable, then sign-in requires the code", async ({ page }) => {
  await signIn(page, OWNER);
  await page.goto(`${W}/admin/#/account`);
  await page.getByLabel("Confirm with your password").fill(PASSWORD);
  await page.getByRole("button", { name: "Enable 2FA" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Code").fill(totp(secret));
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Two-factor authentication is on.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, OWNER, false);
  await expect(page.getByRole("heading", { name: "Two-factor authentication" })).toBeVisible();
  await page.getByLabel(/6-digit code/).fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toHaveText("Invalid code.");
  await page.getByLabel(/6-digit code/).fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Sites" })).toBeVisible();
});
