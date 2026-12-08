import type { CategoryId, Choices, CmpConfig, ServiceConfig } from "./types";

const SCRIPT_SEL = 'script[type="text/plain"][data-category]';
const FRAME_SEL = "iframe[data-src][data-category]";
const DONE = "data-gledach-done";

/** Known embed hosts → default service metadata for placeholders. */
const KNOWN_EMBEDS: Array<[RegExp, ServiceConfig]> = [
  [/(^|\.)youtube(-nocookie)?\.com$|(^|\.)youtu\.be$/, { id: "youtube", name: "YouTube", category: "marketing", provider: "Google Ireland Ltd. / Google LLC", thirdCountry: true }],
  [/(^|\.)google\.[a-z.]+$/, { id: "google-maps", name: "Google Maps", category: "marketing", provider: "Google Ireland Ltd. / Google LLC", thirdCountry: true }],
  [/(^|\.)vimeo\.com$/, { id: "vimeo", name: "Vimeo", category: "marketing", provider: "Vimeo.com, Inc.", thirdCountry: true }],
];

export type Translate = (k: string, v?: Record<string, string | number>) => string;

export interface ActivateContext {
  cfg: CmpConfig;
  choices: Choices;
  services: Record<string, boolean>;
  t: Translate;
  /** Called when the visitor clicks "Load content" on a placeholder. */
  onEmbedConsent: (service: ServiceConfig, always: boolean, frame: HTMLIFrameElement) => void;
}

function categoriesOf(el: Element): CategoryId[] {
  return (el.getAttribute("data-category") || "").split(/[\s,]+/).filter(Boolean) as CategoryId[];
}

export function allowed(el: Element, ctx: Pick<ActivateContext, "choices" | "services">): boolean {
  const svc = el.getAttribute("data-service");
  if (svc && ctx.services[svc]) return true;
  const cats = categoriesOf(el);
  return cats.length > 0 && cats.every((c) => ctx.choices[c] === true);
}

function activateScript(old: HTMLScriptElement): void {
  const s = document.createElement("script");
  for (const a of Array.from(old.attributes)) {
    if (a.name === "type" || a.name === "data-src" || a.name === "data-type") continue;
    s.setAttribute(a.name, a.value);
  }
  s.type = old.getAttribute("data-type") || "text/javascript";
  const src = old.getAttribute("data-src");
  if (src) s.src = src;
  else s.text = old.text;
  s.setAttribute(DONE, "");
  old.replaceWith(s);
}

export function serviceFor(el: Element, cfg: CmpConfig): ServiceConfig {
  const id = el.getAttribute("data-service");
  const cat = (categoriesOf(el)[0] || "marketing") as CategoryId;
  const fromCfg = id ? cfg.services?.find((s) => s.id === id) : undefined;
  if (fromCfg) return fromCfg;
  let host = "";
  try {
    host = new URL(el.getAttribute("data-src") || "", location.href).hostname;
  } catch {
    /* ignore */
  }
  const known = KNOWN_EMBEDS.find(([re]) => re.test(host));
  if (known) return { ...known[1], id: id || known[1].id, category: cat };
  return { id: id || host || "embed", name: el.getAttribute("data-name") || host || "Embed", category: cat, provider: host };
}

function placeholder(frame: HTMLIFrameElement, ctx: ActivateContext): void {
  if (frame.previousElementSibling?.hasAttribute("data-gledach-placeholder")) return;
  const svc = serviceFor(frame, ctx.cfg);
  const { t } = ctx;
  const box = document.createElement("div");
  box.setAttribute("data-gledach-placeholder", svc.id);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", t("embedTitle", { name: svc.name }));
  const w = frame.getAttribute("width");
  const h = frame.getAttribute("height");
  box.style.cssText = `box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:.6em;padding:1.2em;background:#f2f2f2;color:#222;border:1px solid #ccc;border-radius:8px;font:15px/1.45 system-ui,sans-serif;max-width:100%;${w ? `width:${/^\d+$/.test(w) ? w + "px" : w};` : ""}${h ? `min-height:${/^\d+$/.test(h) ? h + "px" : h};` : ""}`;
  const title = document.createElement("strong");
  title.textContent = t("embedTitle", { name: svc.name });
  const text = document.createElement("p");
  text.style.margin = "0";
  text.textContent = t("embedText", { provider: svc.provider || svc.name, third: svc.thirdCountry ? t("embedThird") : "" });
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = t("embedLoad");
  btn.style.cssText = "align-self:flex-start;font:inherit;padding:.5em 1em;border-radius:6px;border:2px solid #222;background:#fff;color:#222;cursor:pointer";
  const label = document.createElement("label");
  const cb = document.createElement("input");
  cb.type = "checkbox";
  label.append(cb, " ", t("embedAlways", { name: svc.name }));
  btn.addEventListener("click", () => ctx.onEmbedConsent(svc, cb.checked, frame));
  box.append(title, text, label, btn);
  if (ctx.cfg.privacyUrl) {
    const a = document.createElement("a");
    a.href = svc.privacyUrl || ctx.cfg.privacyUrl;
    a.textContent = t("privacy");
    box.append(a);
  }
  frame.style.display = "none";
  frame.before(box);
}

export function activateFrame(frame: HTMLIFrameElement): void {
  const ph = frame.previousElementSibling;
  if (ph?.hasAttribute("data-gledach-placeholder")) ph.remove();
  frame.src = frame.getAttribute("data-src")!;
  frame.style.display = "";
  frame.setAttribute(DONE, "");
}

/** Activate everything that is now allowed; show placeholders for blocked iframes. */
export function apply(ctx: ActivateContext, root: ParentNode = document): void {
  for (const s of Array.from(root.querySelectorAll<HTMLScriptElement>(SCRIPT_SEL))) {
    if (!s.hasAttribute(DONE) && allowed(s, ctx)) activateScript(s);
  }
  for (const f of Array.from(root.querySelectorAll<HTMLIFrameElement>(FRAME_SEL))) {
    if (f.hasAttribute(DONE)) continue;
    if (allowed(f, ctx)) activateFrame(f);
    else placeholder(f, ctx);
  }
}

/** Watch for blocked elements inserted later (SPAs, CMS widgets). */
export function observe(getCtx: () => ActivateContext | null): MutationObserver | null {
  if (typeof MutationObserver === "undefined") return null;
  let queued = false;
  const mo = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const ctx = getCtx();
      if (ctx) apply(ctx);
    });
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  return mo;
}
