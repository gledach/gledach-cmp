import { apply, activateFrame, observe, type ActivateContext } from "./blocker";
import { logConsent } from "./api";
import * as gcm from "./consent-mode";
import { detectLang, translator } from "./i18n";
import { allChoices, deleteCookies, gpcEnabled, isValid, makeRecord, readRecord, revoked, writeRecord } from "./state";
import type { CategoryId, Choices, CmpConfig, ConsentMethod, ConsentRecord, ServiceConfig } from "./types";
import { Ui } from "./ui";

export type { CmpConfig, ConsentRecord, Choices, CategoryId };

declare const __VERSION__: string;
export const VERSION: string = typeof __VERSION__ === "string" ? __VERSION__ : "dev";

type Listener = (detail: ConsentDetail) => void;
export interface ConsentDetail {
  consent: ConsentRecord;
  revoked: CategoryId[];
  initial: boolean;
}

export interface GledachCMP {
  version: string;
  ready: Promise<void>;
  open(): void;
  openSettings(): void;
  acceptAll(): void;
  rejectAll(): void;
  /** Withdraw all optional consent (same as Reject all, kept for clarity in privacy policies). */
  withdraw(): void;
  getConsent(): ConsentRecord | null;
  hasConsent(category: CategoryId): boolean;
  on(fn: Listener): () => void;
}

function domReady(fn: () => void): void {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn, { once: true });
  else fn();
}

export function createCMP(initial: Partial<CmpConfig>, loadConfig: () => Promise<CmpConfig>): GledachCMP {
  // 1) Consent Mode defaults synchronously, before any Google tag can run.
  gcm.setDefaults(initial as CmpConfig);

  let cfg: CmpConfig | null = null;
  let ui: Ui | null = null;
  let record: ConsentRecord | null = null;
  let active: ConsentRecord | null = null; // valid decision for the current policy
  const session: Record<string, boolean> = {}; // one-time embed grants
  const listeners = new Set<Listener>();
  const gpc = gpcEnabled();
  let t = translator(detectLang(initial.lang));

  const ctx = (): ActivateContext | null =>
    cfg && {
      cfg,
      choices: active?.c ?? { necessary: true, preferences: false, statistics: false, marketing: false },
      services: { ...(active?.s ?? {}), ...session },
      t,
      onEmbedConsent,
    };

  function emit(rec: ConsentRecord, rev: CategoryId[], init: boolean): void {
    const detail: ConsentDetail = { consent: rec, revoked: rev, initial: init };
    window.dispatchEvent(new CustomEvent("gledach:consent", { detail }));
    for (const fn of listeners) {
      try {
        fn(detail);
      } catch {
        /* listener errors must not break consent handling */
      }
    }
  }

  function decide(choices: Choices, method: ConsentMethod, services?: Record<string, boolean>): void {
    if (!cfg) return;
    const prevChoices = active?.c;
    const prevServices = active?.s ?? {};
    const rec = makeRecord(cfg, choices, method, VERSION, record, services ?? (method === "reject_all" ? {} : prevServices));
    record = active = rec;
    writeRecord(rec, cfg);
    logConsent(cfg.apiBase, cfg.siteId, rec);
    gcm.update(cfg, rec.c);
    const rev = revoked(prevChoices, rec.c);
    const revokedSvcs = Object.keys(prevServices).filter((id) => prevServices[id] && !rec.s[id]);
    const svcs = cfg.services || [];
    deleteCookies(svcs.filter((s) => rev.includes(s.category) || revokedSvcs.includes(s.id)).flatMap((s) => s.cookies || []));
    ui?.close();
    ui?.showFab(true);
    emit(rec, rev, false);
    if ((rev.length || revokedSvcs.length) && cfg.reloadOnWithdraw !== false) {
      // Already-executed scripts cannot be unloaded; a reload guarantees they stop (Art. 7(3) GDPR).
      location.reload();
      return;
    }
    const c = ctx();
    if (c) apply(c);
  }

  function onEmbedConsent(svc: ServiceConfig, always: boolean, frame: HTMLIFrameElement): void {
    if (!cfg) return;
    if (always) {
      decide(active?.c ?? allChoices(cfg, false, gpc), "embed", { ...(active?.s ?? {}), [svc.id]: true });
    } else {
      session[svc.id] = true;
      activateFrame(frame);
    }
  }

  function ensureUi(): Ui {
    if (!ui && cfg) {
      ui = new Ui(cfg, t, {
        acceptAll: () => cfg && decide(allChoices(cfg, true, gpc), "accept_all"),
        rejectAll: () => cfg && decide(allChoices(cfg, false, gpc), "reject_all"),
        save: (c) => decide(c, "custom"),
        dismiss: () => ui?.close(),
      }, gpc);
    }
    return ui!;
  }

  const ready = loadConfig()
    .then((c) => {
      cfg = { ...c, ...stripUndefined(initial) } as CmpConfig;
      t = translator(detectLang(cfg.lang), cfg.texts);
      record = readRecord();
      active = isValid(record, cfg) ? record : null;
      if (active) {
        gcm.update(cfg, active.c);
        emit(active, [], true);
      }
      return new Promise<void>((resolve) =>
        domReady(() => {
          const u = ensureUi();
          const c = ctx();
          if (c) apply(c);
          observe(ctx);
          if (active) u.showFab(true);
          else u.open(false);
          resolve();
        }),
      );
    })
    .catch((err) => {
      // Fail closed: without config nothing optional is activated.
      console.warn("[gledach-cmp] config could not be loaded; optional services stay blocked", err);
    });

  const whenReady = (fn: () => void) => () => void ready.then(fn);

  return {
    version: VERSION,
    ready,
    open: whenReady(() => ensureUi().open(!!active, active?.c)),
    openSettings: whenReady(() => ensureUi().openSettings(!!active, active?.c)),
    acceptAll: whenReady(() => cfg && decide(allChoices(cfg, true, gpc), "accept_all")),
    rejectAll: whenReady(() => cfg && decide(allChoices(cfg, false, gpc), "reject_all")),
    withdraw: whenReady(() => cfg && decide(allChoices(cfg, false, gpc), "withdraw", {})),
    getConsent: () => active,
    hasConsent: (cat) => cat === "necessary" || !!active?.c[cat],
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Partial<T>;
}

/** Read embed options from the <script> tag and an optional inline `window.gledachCMPConfig`. */
export function bootstrap(): GledachCMP | undefined {
  const w = window as unknown as { gledachCMP?: GledachCMP; gledachCMPConfig?: Partial<CmpConfig> };
  if (w.gledachCMP) return w.gledachCMP; // loaded twice
  const script = document.currentScript as HTMLScriptElement | null;
  const d = script?.dataset ?? {};
  const inline = w.gledachCMPConfig || {};
  const apiBase = d.api ?? inline.apiBase ?? (script?.src ? new URL(script.src).origin : "");
  const siteId = d.siteId ?? inline.siteId ?? "";
  const initial: Partial<CmpConfig> = {
    ...inline,
    siteId,
    apiBase,
    lang: d.lang ?? inline.lang,
    consentMode: { ...inline.consentMode, ...(d.waitForUpdate ? { waitForUpdate: Number(d.waitForUpdate) } : {}) },
  };
  const configUrl = d.config ?? (siteId && apiBase ? `${apiBase}/v1/config/${encodeURIComponent(siteId)}` : "");
  const load = (): Promise<CmpConfig> =>
    inline.configVersion && inline.policyVersion
      ? Promise.resolve(initial as CmpConfig)
      : fetch(configUrl, { credentials: "omit" }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<CmpConfig>;
        });
  const cmp = createCMP(initial, load);
  w.gledachCMP = cmp;
  return cmp;
}
