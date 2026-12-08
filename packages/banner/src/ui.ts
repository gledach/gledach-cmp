import type { Translate } from "./blocker";
import { css } from "./styles";
import { usedCategories, gpcDenied } from "./state";
import type { CategoryId, Choices, CmpConfig } from "./types";

export interface UiHandlers {
  acceptAll(): void;
  rejectAll(): void;
  save(choices: Choices): void;
  /** Dismiss without a new decision (only offered when a valid decision already exists). */
  dismiss(): void;
}

type El = HTMLElement;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

/** Only http(s) or same-site relative links (no javascript:/data: URLs from config). */
const safeUrl = (u?: string): u is string => !!u && /^(https?:\/\/|\/(?!\/))/i.test(u);

const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Shadow-DOM banner + preference center + floating re-open button. */
export class Ui {
  host: El;
  root: ShadowRoot;
  private wrap: El;
  private dlg: El;
  private fab: HTMLButtonElement;
  private lastFocus: Element | null = null;
  private canDismiss = false;

  constructor(
    private cfg: CmpConfig,
    private t: Translate,
    private on: UiHandlers,
    private gpc: boolean,
  ) {
    this.host = h("div", { id: "gledach-cmp", "data-gledach-cmp": "" });
    this.root = this.host.attachShadow({ mode: "open" });
    const style = h("style");
    style.textContent = css(cfg.theme);
    this.dlg = h("div", { class: "dlg", role: "dialog", "aria-modal": "true", "aria-labelledby": "g-title", "aria-describedby": "g-desc", tabindex: "-1" });
    this.wrap = h("div", { class: "wrap", hidden: "" }, this.dlg);
    this.fab = h("button", { class: "fab", type: "button", "aria-label": t("reopen"), title: t("reopen"), hidden: "", part: "reopen" });
    this.fab.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5Zm-3.5 8a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm3 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"/></svg>';
    this.fab.addEventListener("click", () => this.open(true));
    this.root.append(style, this.wrap, this.fab);
    this.root.addEventListener("keydown", (e) => this.onKey(e as KeyboardEvent));
    (document.body || document.documentElement).append(this.host);
  }

  get isOpen(): boolean {
    return !this.wrap.hasAttribute("hidden");
  }

  showFab(show: boolean): void {
    if (show && this.cfg.floatingButton !== false) this.fab.removeAttribute("hidden");
    else this.fab.setAttribute("hidden", "");
  }

  /** Open the first layer. `canDismiss` = a valid decision exists, so Escape may close. */
  open(canDismiss: boolean, current?: Choices): void {
    this.canDismiss = canDismiss;
    this.lastFocus = document.activeElement;
    this.renderFirst(current);
    this.wrap.removeAttribute("hidden");
    this.focusFirst();
  }

  openSettings(canDismiss: boolean, current?: Choices): void {
    this.canDismiss = canDismiss;
    this.lastFocus = document.activeElement;
    this.renderSettings(current);
    this.wrap.removeAttribute("hidden");
    this.focusFirst();
  }

  close(): void {
    this.wrap.setAttribute("hidden", "");
    const lf = this.lastFocus as HTMLElement | null;
    if (lf && typeof lf.focus === "function" && lf !== document.body) lf.focus();
  }

  private focusFirst(): void {
    const first = this.dlg.querySelector<HTMLElement>(".btn") || this.dlg;
    first.focus();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (e.key === "Escape") {
      if (this.dlg.querySelector('[data-layer="settings"]')) this.renderFirst(), this.focusFirst();
      else if (this.canDismiss) this.on.dismiss();
      e.preventDefault();
      return;
    }
    if (e.key !== "Tab") return;
    const items = Array.from(this.dlg.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = this.root.activeElement;
    if (e.shiftKey && (active === first || active === this.dlg)) {
      last.focus();
      e.preventDefault();
    } else if (!e.shiftKey && active === last) {
      first.focus();
      e.preventDefault();
    }
  }

  private btn(label: string, action: string, fn: () => void): HTMLButtonElement {
    const b = h("button", { class: "btn", type: "button", "data-action": action, part: "button" }, label);
    b.addEventListener("click", fn);
    return b;
  }

  private links(): El {
    const box = h("div", { class: "links" });
    if (safeUrl(this.cfg.privacyUrl)) box.append(h("a", { href: this.cfg.privacyUrl }, this.t("privacy")));
    if (safeUrl(this.cfg.imprintUrl)) box.append(h("a", { href: this.cfg.imprintUrl }, this.t("imprint")));
    return box;
  }

  private renderFirst(current?: Choices): void {
    const { t, cfg } = this;
    const services = cfg.services || [];
    const third = services.filter((s) => s.thirdCountry).map((s) => s.name);
    const purposes = h("ul", { class: "purposes" });
    for (const c of usedCategories(cfg)) purposes.append(h("li", {}, h("strong", {}, t(`cat_${c}`)), ": ", t(`cat_${c}_desc`)));
    const desc = h("div", { id: "g-desc" }, h("p", {}, t("intro")), purposes);
    if (services.length) desc.append(h("p", { class: "note" }, t("recipients", { count: services.length, names: services.map((s) => s.name).join(", ") })));
    if (third.length) desc.append(h("p", { class: "note" }, t("thirdCountry", { names: third.join(", ") })));
    desc.append(h("p", { class: "note" }, t("withdraw")));
    if (this.gpc) desc.append(h("p", { class: "gpc", "data-gpc": "" }, t("gpc")));
    this.dlg.replaceChildren(
      h("div", { "data-layer": "first" },
        h("h2", { id: "g-title" }, t("title")),
        desc,
        // Equal prominence: identical markup + class for Accept and Reject (EDPB TF, DSK Rn. 49-50, OLG Köln 6 U 80/23).
        h("div", { class: "btns" },
          this.btn(t("rejectAll"), "reject-all", () => this.on.rejectAll()),
          this.btn(t("acceptAll"), "accept-all", () => this.on.acceptAll()),
          this.btn(t("settings"), "settings", () => { this.renderSettings(current); this.focusFirst(); }),
        ),
        this.links(),
      ),
    );
  }

  private renderSettings(current?: Choices): void {
    const { t, cfg } = this;
    const list = h("div", {});
    const necessary: CategoryId[] = ["necessary"];
    for (const c of [...necessary, ...usedCategories(cfg)]) {
      const id = `g-cat-${c}`;
      const input = h("input", { type: "checkbox", role: "switch", class: "sw", id, "data-category": c, "aria-describedby": `${id}-d` });
      if (c === "necessary") {
        input.checked = true;
        input.disabled = true;
      } else {
        // Never pre-ticked: only reflect an earlier explicit choice (Planet49, BGH I ZR 7/16).
        input.checked = !!current?.[c];
      }
      const svcs = (cfg.services || []).filter((s) => s.category === c);
      const block = h("div", { class: "cat" },
        h("div", { class: "row" }, h("label", { for: id }, t(`cat_${c}`), c === "necessary" ? ` (${t("alwaysOn")})` : ""), input),
        h("p", { class: "note", id: `${id}-d` }, t(`cat_${c}_desc`)),
      );
      if (c !== "necessary" && this.gpc && gpcDenied(cfg, c)) block.append(h("p", { class: "gpc" }, t("gpc")));
      if (svcs.length) {
        const ul = h("ul", { class: "svc", "aria-label": t("services") });
        for (const s of svcs) {
          const lang = document.documentElement.lang?.slice(0, 2) || "en";
          const purpose = s.purpose?.[lang] || s.purpose?.en || "";
          ul.append(h("li", {}, h("strong", {}, s.name), s.provider ? ` – ${t("provider")}: ${s.provider}` : "", purpose ? ` – ${purpose}` : "", s.duration ? ` – ${t("duration")}: ${s.duration}` : "", s.thirdCountry ? ` – ${t("outsideEu")}` : ""));
        }
        block.append(ul);
      }
      list.append(block);
    }
    const read = (): Choices => {
      const out: Choices = { necessary: true, preferences: false, statistics: false, marketing: false };
      for (const el of Array.from(list.querySelectorAll<HTMLInputElement>("input[data-category]"))) out[el.dataset.category as CategoryId] = el.checked;
      out.necessary = true;
      return out;
    };
    this.dlg.replaceChildren(
      h("div", { "data-layer": "settings" },
        h("h2", { id: "g-title" }, t("settingsTitle")),
        h("p", { id: "g-desc" }, t("settingsIntro")),
        list,
        h("div", { class: "btns" },
          this.btn(t("rejectAll"), "reject-all", () => this.on.rejectAll()),
          this.btn(t("save"), "save", () => this.on.save(read())),
          this.btn(t("acceptAll"), "accept-all", () => this.on.acceptAll()),
        ),
        this.links(),
      ),
    );
  }
}
