// Demo + test server for gledach CMP (no dependencies). Mimics the Worker API for e2e tests. Port: DEMO_PORT (or PORT), default 4173.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, join } from "node:path";

const PORT = Number(process.env.DEMO_PORT || process.env.PORT || 4173);
const here = new URL(".", import.meta.url).pathname;
const bannerPath = new URL("../../packages/banner/dist/gledach-cmp.js", import.meta.url).pathname;

const state = { policyVersion: "1", hits: [], consents: [], requests: [] };
const types = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8" };

const config = () => ({
  siteId: "demo",
  configVersion: "1",
  policyVersion: state.policyVersion,
  privacyUrl: "/privacy.html",
  imprintUrl: "/imprint.html",
  services: [
    { id: "google-analytics", name: "Google Analytics", category: "statistics", provider: "Google Ireland Ltd.", thirdCountry: true, cookies: ["_ga*"] },
    { id: "fake-analytics", name: "FakeAnalytics", category: "statistics", provider: "Demo GmbH", cookies: ["_fa*"] },
    { id: "fake-pixel", name: "FakePixel", category: "marketing", provider: "Demo Ads GmbH", cookies: ["_fp*"] },
    { id: "youtube", name: "YouTube", category: "marketing", provider: "Google Ireland Ltd.", thirdCountry: true },
  ],
});

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Cache-Control": "no-store", ...headers });
  res.end(body);
}

createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  if (!p.startsWith("/__test")) state.requests.push(p);

  if (p === "/__test/state") return send(res, 200, JSON.stringify(state), { "Content-Type": "application/json" });
  if (p === "/__test/reset") {
    state.policyVersion = url.searchParams.get("policy") || "1";
    state.hits = [];
    state.consents = [];
    state.requests = [];
    return send(res, 204, "");
  }
  if (p === "/__test/policy") {
    state.policyVersion = url.searchParams.get("v") || "1";
    return send(res, 204, "");
  }
  if (p === "/gledach-cmp.js") return send(res, 200, readFileSync(bannerPath), { "Content-Type": types[".js"] });
  if (p === "/v1/config/demo") return send(res, 200, JSON.stringify(config()), { "Content-Type": "application/json" });
  if (p === "/v1/consent" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        state.consents.push(JSON.parse(body));
      } catch {
        return send(res, 400, "{}");
      }
      send(res, 201, JSON.stringify({ ok: true }), { "Content-Type": "application/json" });
    });
    return;
  }
  if (p === "/sitemap.xml") {
    const o = `http://${req.headers.host}`;
    const urls = ["/", "/privacy.html", "/imprint.html"].map((u) => `<url><loc>${o}${u}</loc></url>`).join("");
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, { "Content-Type": "application/xml" });
  }
  if (p === "/collect") {
    state.hits.push({ t: url.searchParams.get("t"), at: Date.now() });
    return send(res, 204, "", { "Set-Cookie": "_fa_srv=1; Path=/; Max-Age=3600" });
  }
  const file = join(here, p === "/" ? "index.html" : p.slice(1));
  if (file.startsWith(here) && existsSync(file) && !file.endsWith(".mjs")) {
    return send(res, 200, readFileSync(file), { "Content-Type": types[extname(file)] || "text/plain" });
  }
  send(res, 404, "not found");
}).listen(PORT, () => console.log(`gledach CMP demo on http://localhost:${PORT}`));
