import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCMP } from "../src/index";
import { COOKIE_NAME, readRecord } from "../src/state";
import type { CmpConfig } from "../src/types";

const base: CmpConfig = {
  siteId: "demo", configVersion: "c1", policyVersion: "p1", apiBase: "https://api.example", privacyUrl: "/privacy", imprintUrl: "/imprint",
  services: [{ id: "fa", name: "FakeAnalytics", category: "statistics", provider: "Fake GmbH", cookies: ["_fa*"] }],
};

function reset() {
  document.body.innerHTML = "";
  for (const c of document.cookie.split(";")) {
    const n = c.split("=")[0]!.trim();
    if (n) document.cookie = `${n}=; Max-Age=0; Path=/`;
  }
  delete (window as { dataLayer?: unknown }).dataLayer;
  delete (window as { gtag?: unknown }).gtag;
  Object.defineProperty(navigator, "globalPrivacyControl", { value: undefined, configurable: true });
}

const shadow = () => document.querySelector("#gledach-cmp")!.shadowRoot!;
const click = (action: string) => (shadow().querySelector(`[data-action="${action}"]`) as HTMLButtonElement).click();

describe("createCMP", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    reset();
    fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 201 })));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("shows first layer with equal Accept/Reject buttons and no pre-ticked boxes", async () => {
    const cmp = createCMP({}, async () => base);
    await cmp.ready;
    const root = shadow();
    const dlg = root.querySelector('[role="dialog"]')!;
    expect(dlg.getAttribute("aria-modal")).toBe("true");
    const accept = root.querySelector('[data-action="accept-all"]')!;
    const reject = root.querySelector('[data-action="reject-all"]')!;
    expect(accept.className).toBe(reject.className);
    expect(accept.parentElement).toBe(reject.parentElement);
    expect(root.textContent).toContain("Privacy policy");
    click("settings");
    const boxes = Array.from(root.querySelectorAll<HTMLInputElement>("input[data-category]"));
    expect(boxes.find((b) => b.dataset.category === "necessary")!.disabled).toBe(true);
    expect(boxes.filter((b) => b.dataset.category !== "necessary").every((b) => !b.checked)).toBe(true);
  });

  it("Accept all stores, logs, updates Consent Mode and emits event", async () => {
    const cmp = createCMP({}, async () => base);
    await cmp.ready;
    const events: unknown[] = [];
    window.addEventListener("gledach:consent", (e) => events.push((e as CustomEvent).detail), { once: true });
    click("accept-all");
    const rec = readRecord()!;
    expect(rec.c).toEqual({ necessary: true, preferences: true, statistics: true, marketing: true });
    expect(rec.m).toBe("accept_all");
    expect(cmp.hasConsent("statistics")).toBe(true);
    expect(events).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith("https://api.example/v1/consent", expect.objectContaining({ method: "POST", keepalive: true, credentials: "omit" }));
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body);
    expect(body).toMatchObject({ siteId: "demo", consentId: rec.id, policyVersion: "p1", choices: rec.c, gpc: false });
    const dl = (window as unknown as { dataLayer: IArguments[] }).dataLayer.map((a) => Array.from(a));
    expect(dl[0]!.slice(0, 2)).toEqual(["consent", "default"]);
    expect(dl.slice(-1)[0]!.slice(0, 2)).toEqual(["consent", "update"]);
    expect(shadow().querySelector(".fab")!.hasAttribute("hidden")).toBe(false);
  });

  it("custom selection only grants chosen categories", async () => {
    const cmp = createCMP({}, async () => base);
    await cmp.ready;
    click("settings");
    (shadow().querySelector('input[data-category="statistics"]') as HTMLInputElement).click();
    click("save");
    expect(readRecord()!.c).toEqual({ necessary: true, preferences: false, statistics: true, marketing: false });
    expect(readRecord()!.m).toBe("custom");
  });

  it("does not show the banner again when a valid decision exists", async () => {
    let cmp = createCMP({}, async () => base);
    await cmp.ready;
    click("reject-all");
    reset2();
    cmp = createCMP({}, async () => base);
    await cmp.ready;
    expect(shadow().querySelector(".wrap")!.hasAttribute("hidden")).toBe(true);
    expect(cmp.getConsent()!.m).toBe("reject_all");
  });

  it("re-asks when the policy version changes", async () => {
    let cmp = createCMP({}, async () => base);
    await cmp.ready;
    click("accept-all");
    reset2();
    cmp = createCMP({}, async () => ({ ...base, policyVersion: "p2" }));
    await cmp.ready;
    expect(shadow().querySelector(".wrap")!.hasAttribute("hidden")).toBe(false);
    expect(cmp.getConsent()).toBeNull();
  });

  it("GPC keeps marketing off on Accept all and shows a notice", async () => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
    const cmp = createCMP({}, async () => base);
    await cmp.ready;
    expect(shadow().querySelector("[data-gpc]")).not.toBeNull();
    click("accept-all");
    expect(readRecord()!.c.marketing).toBe(false);
    expect(readRecord()!.gpc).toBe(true);
  });

  it("withdrawal deletes service cookies and reloads", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload, protocol: "http:", hostname: "localhost", href: "http://localhost/" });
    const cmp = createCMP({}, async () => base);
    await cmp.ready;
    click("accept-all");
    document.cookie = "_fa_id=123; Path=/";
    cmp.withdraw();
    await cmp.ready;
    await Promise.resolve();
    expect(readRecord()!.c.statistics).toBe(false);
    expect(document.cookie).not.toContain("_fa_id");
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("fails closed when config cannot load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cmp = createCMP({}, async () => { throw new Error("offline"); });
    await cmp.ready;
    expect(cmp.hasConsent("statistics")).toBe(false);
    expect(document.querySelector("#gledach-cmp")).toBeNull();
    warn.mockRestore();
  });
});

/** Simulate a new page load: keep cookies, drop DOM + dataLayer. */
function reset2() {
  document.body.innerHTML = "";
  delete (window as { dataLayer?: unknown }).dataLayer;
  delete (window as { gtag?: unknown }).gtag;
  expect(document.cookie).toContain(COOKIE_NAME);
}
