import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCMP } from "../src/index";
import { css } from "../src/styles";
import type { CmpConfig } from "../src/types";

describe("config hardening", () => {
  it("drops theme values that could break out of the CSS", () => {
    const out = css({ primary: "red;}body{display:none", radius: "1px;x", font: "x}{y", background: "#fff" });
    expect(out).not.toContain("body{display:none");
    expect(out).toContain("--p:#1f3a5f");
    expect(out).toContain("--bg:#fff");
    expect(out).toContain("--r:10px");
    expect(out).not.toContain("x}{y");
  });

  describe("links", () => {
    beforeEach(() => {
      document.body.innerHTML = "";
      document.cookie = "gledach_consent=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/";
      vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}"))));
    });
    it("never renders javascript: privacy/imprint links", async () => {
      const cfg: CmpConfig = { siteId: "demo", configVersion: "1", policyVersion: "1", apiBase: "https://api.example", privacyUrl: "javascript:alert(1)", imprintUrl: "/impressum" };
      const cmp = createCMP({}, async () => cfg);
      await cmp.ready;
      const hrefs = Array.from(document.querySelector("#gledach-cmp")!.shadowRoot!.querySelectorAll("a")).map((a) => a.getAttribute("href"));
      expect(hrefs).toEqual(["/impressum"]);
    });
  });
});
