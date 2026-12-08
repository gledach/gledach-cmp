import { beforeEach, describe, expect, it, vi } from "vitest";
import { allowed, apply, serviceFor, type ActivateContext } from "../src/blocker";
import { translator } from "../src/i18n";
import type { Choices, CmpConfig } from "../src/types";

const cfg: CmpConfig = { siteId: "demo", configVersion: "1", policyVersion: "1", privacyUrl: "/privacy" };
const none: Choices = { necessary: true, preferences: false, statistics: false, marketing: false };

function ctx(choices: Partial<Choices> = {}, services: Record<string, boolean> = {}, onEmbedConsent = vi.fn()): ActivateContext {
  return { cfg, choices: { ...none, ...choices }, services, t: translator("en"), onEmbedConsent };
}

describe("blocker", () => {
  beforeEach(() => (document.body.innerHTML = ""));

  it("requires all listed categories", () => {
    const el = document.createElement("script");
    el.setAttribute("data-category", "statistics marketing");
    expect(allowed(el, ctx({ statistics: true }))).toBe(false);
    expect(allowed(el, ctx({ statistics: true, marketing: true }))).toBe(true);
  });

  it("leaves text/plain scripts inert without consent", () => {
    document.body.innerHTML = '<script type="text/plain" data-category="statistics">window.__ran = 1</script>';
    apply(ctx());
    expect(document.querySelector("script")!.type).toBe("text/plain");
  });

  it("activates inline and external scripts after consent, keeping attributes", () => {
    document.body.innerHTML =
      '<script type="text/plain" data-category="statistics" id="a">1</script>' +
      '<script type="text/plain" data-category="statistics" data-src="https://t.example/x.js" async id="b"></script>' +
      '<script type="text/plain" data-category="statistics" data-type="module" id="c">2</script>';
    apply(ctx({ statistics: true }));
    const a = document.getElementById("a") as HTMLScriptElement;
    const b = document.getElementById("b") as HTMLScriptElement;
    const c = document.getElementById("c") as HTMLScriptElement;
    expect(a.type).toBe("text/javascript");
    expect(a.hasAttribute("data-gledach-done")).toBe(true);
    expect(b.src).toBe("https://t.example/x.js");
    expect(b.hasAttribute("async")).toBe(true);
    expect(c.type).toBe("module");
  });

  it("shows a placeholder for blocked iframes and never sets src", () => {
    document.body.innerHTML = '<iframe data-src="https://www.youtube-nocookie.com/embed/abc" data-category="marketing" width="560" height="315"></iframe>';
    apply(ctx());
    const f = document.querySelector("iframe")!;
    expect(f.getAttribute("src")).toBeNull();
    const ph = document.querySelector("[data-gledach-placeholder]")!;
    expect(ph.getAttribute("data-gledach-placeholder")).toBe("youtube");
    expect(ph.textContent).toContain("YouTube");
    expect(ph.textContent).toContain("outside the EU");
    // idempotent
    apply(ctx());
    expect(document.querySelectorAll("[data-gledach-placeholder]").length).toBe(1);
  });

  it("per-embed consent callback receives the service and frame", () => {
    document.body.innerHTML = '<iframe data-src="https://www.google.com/maps/embed?pb=1" data-category="marketing"></iframe>';
    const cb = vi.fn();
    apply(ctx({}, {}, cb));
    (document.querySelector("[data-gledach-placeholder] button") as HTMLButtonElement).click();
    expect(cb).toHaveBeenCalledOnce();
    expect(cb.mock.calls[0]![0].id).toBe("google-maps");
    expect(cb.mock.calls[0]![2]).toBe(document.querySelector("iframe"));
  });

  it("loads iframe when category or the specific service is granted", () => {
    document.body.innerHTML = '<iframe data-src="https://www.youtube.com/embed/x" data-category="marketing" data-service="youtube"></iframe>';
    apply(ctx());
    apply(ctx({}, { youtube: true }));
    expect(document.querySelector("iframe")!.getAttribute("src")).toBe("https://www.youtube.com/embed/x");
    expect(document.querySelector("[data-gledach-placeholder]")).toBeNull();
  });

  it("prefers configured service metadata", () => {
    const el = document.createElement("iframe");
    el.setAttribute("data-service", "yt");
    el.setAttribute("data-category", "marketing");
    expect(serviceFor(el, { ...cfg, services: [{ id: "yt", name: "My YT", category: "marketing" }] }).name).toBe("My YT");
  });
});
