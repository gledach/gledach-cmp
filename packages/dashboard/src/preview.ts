// Runs inside /admin/preview.html (same origin as the dashboard). Shows the banner with the *draft* config.
const raw = sessionStorage.getItem("gledach-preview");
document.cookie = "gledach_consent=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/";
if (raw) {
  const cfg = JSON.parse(raw) as { siteId: string };
  (window as unknown as { gledachCMPConfig: unknown }).gledachCMPConfig = cfg;
  const s = document.createElement("script");
  s.src = "/v1/banner/latest/gledach-cmp.js";
  s.dataset.siteId = cfg.siteId;
  document.head.append(s);
}
