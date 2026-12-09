import { useEffect, useRef, useState } from "preact/hooks";
import { de as deTexts, en as enTexts } from "../../banner/src/i18n";
import { ApiError, del, get, orgApi, post, put, type LogRecord, type Org, type Service, type Site, type SiteConfig, type Stats, type Version } from "./api";
import { CATEGORIES, fmtDate, mergeDeclaration, OPTIONAL_CATEGORIES, parseOrigins, previewConfig, TEXT_KEYS } from "./lib";
import { go } from "./router";

// Built-in banner texts, shown as placeholders: an empty field means "use the default".
const DEFAULT_TEXTS: Record<"de" | "en", Record<string, string>> = { de: deTexts, en: enTexts };

const TABS = [
  ["general", "General"],
  ["banner", "Texts"],
  ["services", "Services"],
  ["theme", "Theme & preview"],
  ["publish", "Publish"],
  ["log", "Consent log"],
  ["stats", "Stats"],
] as const;

export function SiteView({ org, siteId, tab }: { org: Org; siteId: string; tab: string }) {
  const [site, setSite] = useState<Site | null>(null);
  const [draft, setDraft] = useState<SiteConfig>({});
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const base = `${orgApi(org.id)}/sites/${encodeURIComponent(siteId)}`;
  const canEdit = org.permissions.includes("site:update");

  async function load() {
    const r = await get<{ site: Site }>(base);
    setSite(r.site);
    setDraft(r.site.draft);
    setDirty(false);
  }
  useEffect(() => {
    load().catch((e) => setMsg({ kind: "error", text: String(e.message) }));
  }, [org.id, siteId]);

  const edit = (patch: Partial<SiteConfig>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  async function saveDraft() {
    try {
      const r = await put<{ site: Site }>(base, { draft });
      setSite(r.site);
      setDraft(r.site.draft);
      setDirty(false);
      setMsg({ kind: "ok", text: "Draft saved. Publish to make it live." });
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message });
    }
  }
  if (!site) return <p class="muted">{msg?.text || "Loading…"}</p>;
  const current = TABS.some(([t]) => t === tab) ? tab : "general";
  return (
    <section>
      <div class="titlebar">
        <h1>{site.name}</h1>
        <span class="pill">config v{site.configVersion} · policy v{site.policyVersion}</span>
        {site.unpublishedChanges && <span class="pill warn" data-testid="unpublished">unpublished changes</span>}
      </div>
      <nav class="tabs" aria-label="Site sections">
        {TABS.map(([t, label]) => (
          <a href={`#/sites/${site.id}/${t}`} aria-current={t === current ? "page" : undefined}>{label}</a>
        ))}
      </nav>
      {msg && <p class={msg.kind} role="status">{msg.text}</p>}
      {["banner", "services", "theme"].includes(current) && canEdit && (
        <div class="savebar">
          <button class="primary" disabled={!dirty} onClick={saveDraft} data-testid="save-draft">Save draft</button>
          {dirty && <span class="muted">Unsaved edits</span>}
        </div>
      )}
      {current === "general" && <General org={org} site={site} base={base} onSaved={(s) => { setSite(s); setMsg({ kind: "ok", text: "Saved." }); }} />}
      {current === "banner" && <Texts draft={draft} edit={edit} readOnly={!canEdit} />}
      {current === "services" && <Services draft={draft} edit={edit} readOnly={!canEdit} />}
      {current === "theme" && <Theme site={site} draft={draft} edit={edit} readOnly={!canEdit} />}
      {current === "publish" && <Publish org={org} site={site} base={base} dirty={dirty} onPublished={load} />}
      {current === "log" && <ConsentLog org={org} base={base} siteId={site.id} />}
      {current === "stats" && <StatsView base={base} />}
    </section>
  );
}

function General({ org, site, base, onSaved }: { org: Org; site: Site; base: string; onSaved: (s: Site) => void }) {
  const [name, setName] = useState(site.name);
  const [origins, setOrigins] = useState(site.allowedOrigins.join("\n"));
  const [ipMode, setIpMode] = useState(site.ipMode);
  const [retention, setRetention] = useState(String(site.retentionDays));
  const [err, setErr] = useState("");
  const ro = !org.permissions.includes("site:update");
  async function save(e: Event) {
    e.preventDefault();
    setErr("");
    try {
      const r = await put<{ site: Site }>(base, { name, allowedOrigins: parseOrigins(origins), ipMode, retentionDays: Number(retention) });
      onSaved(r.site);
    } catch (x) {
      setErr((x as Error).message);
    }
  }
  async function remove() {
    if (!confirm(`Disable site ${site.id}? Consent records are kept until their retention ends.`)) return;
    await del(base);
    go("/");
  }
  const origin = location.origin;
  return (
    <form class="card" onSubmit={save}>
      <label class="field"><span>Name</span><input name="name" value={name} disabled={ro} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <label class="field">
        <span>Allowed origins (one per line)</span>
        <textarea name="origins" rows={3} disabled={ro} value={origins} onInput={(e) => setOrigins((e.target as HTMLTextAreaElement).value)} />
        <small>Only these origins may load the config and log consent, e.g. https://www.example.de</small>
      </label>
      <div class="row">
        <label class="field">
          <span>IP address in consent log</span>
          <select name="ipMode" disabled={ro} value={ipMode} onChange={(e) => setIpMode((e.target as HTMLSelectElement).value)}>
            <option value="none">Not stored (recommended)</option>
            <option value="truncated">Truncated (/24, /48)</option>
            <option value="hashed">Daily-salted hash</option>
          </select>
        </label>
        <label class="field">
          <span>Retention (days)</span>
          <input name="retention" type="number" min={30} max={3650} disabled={ro} value={retention} onInput={(e) => setRetention((e.target as HTMLInputElement).value)} />
          <small>Proof of consent: typically 3 years (limitation period).</small>
        </label>
      </div>
      {err && <p class="error" role="alert">{err}</p>}
      {!ro && <button class="primary">Save settings</button>}
      <h3>Embed snippet</h3>
      <pre class="code" data-testid="snippet">{`<script src="${origin}/v1/banner/latest/gledach-cmp.js" data-site-id="${site.id}"></script>`}</pre>
      <p class="muted">Pin a version (/v1/banner/0.1.0/…) in production for immutable caching. Place it first in &lt;head&gt;; mark trackers with type="text/plain" data-category="statistics".</p>
      {org.permissions.includes("site:delete") && <button type="button" class="danger" onClick={remove}>Disable site</button>}
    </form>
  );
}

function Texts({ draft, edit, readOnly }: { draft: SiteConfig; edit: (p: Partial<SiteConfig>) => void; readOnly: boolean }) {
  const texts = draft.texts || {};
  const setText = (lang: string, key: string, v: string) => edit({ texts: { ...texts, [lang]: { ...(texts[lang] || {}), [key]: v } } });
  const cats = draft.categories || [...OPTIONAL_CATEGORIES];
  return (
    <div class="card">
      <div class="row">
        <label class="field"><span>Privacy policy URL</span><input name="privacyUrl" disabled={readOnly} value={draft.privacyUrl || ""} onInput={(e) => edit({ privacyUrl: (e.target as HTMLInputElement).value })} /></label>
        <label class="field"><span>Imprint URL</span><input name="imprintUrl" disabled={readOnly} value={draft.imprintUrl || ""} onInput={(e) => edit({ imprintUrl: (e.target as HTMLInputElement).value })} /></label>
        <label class="field">
          <span>Default language</span>
          <select name="lang" disabled={readOnly} value={draft.lang || ""} onChange={(e) => edit({ lang: (e.target as HTMLSelectElement).value || undefined })}>
            <option value="">Auto (browser)</option><option value="de">Deutsch</option><option value="en">English</option>
          </select>
        </label>
      </div>
      <fieldset class="field">
        <legend>Categories shown</legend>
        {OPTIONAL_CATEGORIES.map((c) => (
          <label class="check">
            <input type="checkbox" disabled={readOnly} checked={cats.includes(c)} onChange={(e) => edit({ categories: (e.target as HTMLInputElement).checked ? [...cats, c] : cats.filter((x) => x !== c) })} /> {c}
          </label>
        ))}
      </fieldset>
      <p class="muted">Leave a text empty to use the built-in, legally reviewed-style default. Accept and Reject must stay equally prominent – styling is fixed.</p>
      <table class="grid">
        <thead><tr><th>Key</th><th>Deutsch</th><th>English</th></tr></thead>
        <tbody>
          {TEXT_KEYS.map((k) => (
            <tr>
              <td><code>{k}</code></td>
              {(["de", "en"] as const).map((l) => (
                <td>
                  {k === "intro" ? (
                    <textarea name={`${l}.${k}`} rows={3} disabled={readOnly} placeholder={DEFAULT_TEXTS[l][k]} value={texts[l]?.[k] || ""} onInput={(e) => setText(l, k, (e.target as HTMLTextAreaElement).value)} />
                  ) : (
                    <input name={`${l}.${k}`} disabled={readOnly} placeholder={DEFAULT_TEXTS[l][k]} value={texts[l]?.[k] || ""} onInput={(e) => setText(l, k, (e.target as HTMLInputElement).value)} />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Services({ draft, edit, readOnly }: { draft: SiteConfig; edit: (p: Partial<SiteConfig>) => void; readOnly: boolean }) {
  const services = draft.services || [];
  const [importMsg, setImportMsg] = useState("");
  const set = (i: number, patch: Partial<Service>) => edit({ services: services.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  async function importFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const r = mergeDeclaration(draft, JSON.parse(await f.text()));
      edit({ services: r.config.services });
      setImportMsg(`Imported: ${r.added.length} new, ${r.updated.length} updated services. Review and save the draft.`);
    } catch (x) {
      setImportMsg((x as Error).message);
    }
  }
  return (
    <div class="card">
      <table class="grid services">
        <thead><tr><th>ID</th><th>Name</th><th>Category</th><th>Provider</th><th>Cookies</th><th>Duration</th><th>3rd country</th><th>Purpose (de)</th><th /></tr></thead>
        <tbody>
          {services.map((s, i) => (
            <tr>
              <td><input aria-label="Service ID" disabled={readOnly} value={s.id} onInput={(e) => set(i, { id: (e.target as HTMLInputElement).value })} /></td>
              <td><input aria-label="Name" disabled={readOnly} value={s.name} onInput={(e) => set(i, { name: (e.target as HTMLInputElement).value })} /></td>
              <td>
                <select aria-label="Category" disabled={readOnly} value={s.category} onChange={(e) => set(i, { category: (e.target as HTMLSelectElement).value })}>
                  {CATEGORIES.map((c) => <option value={c}>{c}</option>)}
                </select>
              </td>
              <td><input aria-label="Provider" disabled={readOnly} value={s.provider || ""} onInput={(e) => set(i, { provider: (e.target as HTMLInputElement).value })} /></td>
              <td><input aria-label="Cookies" disabled={readOnly} value={(s.cookies || []).join(", ")} onInput={(e) => set(i, { cookies: parseOrigins((e.target as HTMLInputElement).value) })} /></td>
              <td><input aria-label="Duration" disabled={readOnly} value={s.duration || ""} onInput={(e) => set(i, { duration: (e.target as HTMLInputElement).value })} /></td>
              <td><input aria-label="Third country" type="checkbox" disabled={readOnly} checked={!!s.thirdCountry} onChange={(e) => set(i, { thirdCountry: (e.target as HTMLInputElement).checked })} /></td>
              <td><input aria-label="Purpose (de)" disabled={readOnly} value={s.purpose?.de || ""} onInput={(e) => set(i, { purpose: { ...(s.purpose || {}), de: (e.target as HTMLInputElement).value } })} /></td>
              <td>{!readOnly && <button class="link" aria-label={`Remove ${s.name}`} onClick={() => edit({ services: services.filter((_, j) => j !== i) })}>✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!readOnly && (
        <div class="row">
          <button onClick={() => edit({ services: [...services, { id: `service-${services.length + 1}`, name: "New service", category: "statistics" }] })}>Add service</button>
          <label class="button">Import scanner declaration.json<input type="file" accept="application/json" hidden onChange={importFile} /></label>
        </div>
      )}
      {importMsg && <p class="muted" role="status">{importMsg}</p>}
    </div>
  );
}

function Theme({ site, draft, edit, readOnly }: { site: Site; draft: SiteConfig; edit: (p: Partial<SiteConfig>) => void; readOnly: boolean }) {
  const theme = draft.theme || {};
  const [lang, setLang] = useState("de");
  const frame = useRef<HTMLIFrameElement>(null);
  const setT = (k: string, v: string) => edit({ theme: { ...theme, [k]: v } });
  useEffect(() => {
    const t = setTimeout(() => {
      sessionStorage.setItem("gledach-preview", JSON.stringify(previewConfig(site.id, draft, lang)));
      frame.current?.contentWindow?.location.reload();
    }, 250);
    return () => clearTimeout(t);
  }, [draft, lang]);
  const colors: Array<[string, string, string]> = [["primary", "Button colour", "#1f3a5f"], ["primaryText", "Button text", "#ffffff"], ["background", "Background", "#ffffff"], ["text", "Text", "#1a1a1a"]];
  return (
    <div class="split">
      <div class="card">
        {colors.map(([k, label, d]) => (
          <label class="field color">
            <span>{label}</span>
            <input type="color" disabled={readOnly} value={theme[k] && /^#[0-9a-f]{6}$/i.test(theme[k]!) ? theme[k] : d} onInput={(e) => setT(k, (e.target as HTMLInputElement).value)} />
            <input name={`theme.${k}`} disabled={readOnly} value={theme[k] || ""} placeholder={d} onInput={(e) => setT(k, (e.target as HTMLInputElement).value)} />
          </label>
        ))}
        <label class="field"><span>Corner radius</span><input name="theme.radius" disabled={readOnly} value={theme.radius || ""} placeholder="10px" onInput={(e) => setT("radius", (e.target as HTMLInputElement).value)} /></label>
        <label class="field"><span>Font stack</span><input name="theme.font" disabled={readOnly} value={theme.font || ""} placeholder="system-ui, sans-serif" onInput={(e) => setT("font", (e.target as HTMLInputElement).value)} /></label>
        <p class="muted">Both first-layer buttons always share the same style (equal prominence, EDPB/DSK).</p>
      </div>
      <div class="card preview">
        <div class="row">
          <strong>Live preview (draft)</strong>
          <select aria-label="Preview language" value={lang} onChange={(e) => setLang((e.target as HTMLSelectElement).value)}><option value="de">DE</option><option value="en">EN</option></select>
        </div>
        <iframe ref={frame} title="Banner preview" src="/admin/preview.html" data-testid="preview" />
      </div>
    </div>
  );
}

function Publish({ org, site, base, dirty, onPublished }: { org: Org; site: Site; base: string; dirty: boolean; onPublished: () => Promise<void> }) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [reconsent, setReconsent] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const can = org.permissions.includes("site:publish");
  const load = () => get<{ versions: Version[] }>(`${base}/versions`).then((r) => setVersions(r.versions));
  useEffect(() => {
    load();
  }, [site.configVersion]);
  async function publish() {
    if (reconsent && !confirm("Bump the policy version? Every visitor will be asked for consent again.")) return;
    try {
      const r = await post<{ configVersion: string; policyVersion: string }>(`${base}/publish`, { reconsent, note });
      setMsg(`Published config v${r.configVersion} (policy v${r.policyVersion}). Live immediately.`);
      setNote("");
      setReconsent(false);
      await onPublished();
    } catch (x) {
      setMsg((x as Error).message);
    }
  }
  return (
    <div class="card">
      {can ? (
        <>
          {dirty && <p class="warn">You have unsaved edits – save the draft first.</p>}
          <label class="field"><span>Change note</span><input name="note" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="e.g. added Vimeo" /></label>
          <label class="check">
            <input type="checkbox" name="reconsent" checked={reconsent} onChange={(e) => setReconsent((e.target as HTMLInputElement).checked)} />
            New policy version – ask all visitors again (required when purposes or recipients change)
          </label>
          <button class="primary" data-testid="publish" disabled={dirty} onClick={publish}>Publish</button>
        </>
      ) : (
        <p class="muted">Your role cannot publish.</p>
      )}
      {msg && <p role="status" data-testid="publish-msg">{msg}</p>}
      <h3>History</h3>
      <table class="grid">
        <thead><tr><th>Config</th><th>Policy</th><th>Re-consent</th><th>Published</th><th>By</th><th>Note</th></tr></thead>
        <tbody>
          {versions.map((v) => (
            <tr><td>v{v.config_version}</td><td>v{v.policy_version}</td><td>{v.reconsent ? "yes" : ""}</td><td>{fmtDate(v.published_at)}</td><td>{v.published_by}</td><td>{v.note}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConsentLog({ org, base, siteId }: { org: Org; base: string; siteId: string }) {
  const [records, setRecords] = useState<LogRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const canExport = org.permissions.includes("consent:export");
  async function load(before?: string) {
    setErr("");
    const params = new URLSearchParams();
    if (q.trim()) params.set("consentId", q.trim());
    if (before) params.set("before", before);
    try {
      const r = await get<{ records: LogRecord[]; nextBefore: string | null }>(`${base}/consents?${params}`);
      setRecords(before ? [...records, ...r.records] : r.records);
      setNext(r.nextBefore);
    } catch (x) {
      setErr((x as ApiError).message);
    }
  }
  useEffect(() => {
    load();
  }, [base]);
  const id = q.trim();
  return (
    <div class="card">
      <form class="row" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <label class="field grow"><span>Consent ID (from the visitor's banner / cookie)</span><input name="consentId" value={q} placeholder="xxxxxxxx-xxxx-4xxx-…" onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></label>
        <button>Search</button>
      </form>
      {err && <p class="error">{err}</p>}
      {id && records.length > 0 && canExport && (
        <p class="row">
          Proof of consent export:
          <a class="button" data-testid="export-json" href={`${base}/consents/${encodeURIComponent(id)}/export?format=json`} download={`consent-${siteId}-${id}.json`}>JSON</a>
          <a class="button" href={`${base}/consents/${encodeURIComponent(id)}/export?format=csv`} download={`consent-${siteId}-${id}.csv`}>CSV</a>
        </p>
      )}
      <table class="grid" data-testid="log">
        <thead><tr><th>Time</th><th>Decision</th><th>Categories</th><th>Policy</th><th>Config</th><th>GPC</th><th>Browser</th><th>Receipt</th></tr></thead>
        <tbody>
          {records.map((r) => (
            <tr>
              <td>{fmtDate(r.created_at)}</td>
              <td><span class={`pill m-${r.method}`}>{r.method.replace("_", " ")}</span></td>
              <td>{OPTIONAL_CATEGORIES.filter((c) => r.choices[c]).join(", ") || "necessary only"}</td>
              <td>v{r.policy_version}</td><td>v{r.config_version}</td><td>{r.gpc ? "yes" : ""}</td><td>{r.ua_family || ""}</td>
              <td><code title="Receipt ID (returned to the browser)">{r.receipt_id.slice(0, 8)}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!records.length && <p class="muted">No records.</p>}
      {next && <button onClick={() => load(next)}>Load more</button>}
    </div>
  );
}

function StatsView({ base }: { base: string }) {
  const [days, setDays] = useState(30);
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    get<Stats>(`${base}/stats?days=${days}`).then(setS);
  }, [base, days]);
  if (!s) return <p class="muted">Loading…</p>;
  const bars: Array<[string, number]> = [["Accept all", s.rates.acceptAll], ["Reject all", s.rates.rejectAll], ["Custom", s.rates.custom]];
  return (
    <div class="card">
      <div class="row">
        <select aria-label="Period" value={String(days)} onChange={(e) => setDays(Number((e.target as HTMLSelectElement).value))}>
          {[7, 30, 90, 365].map((d) => <option value={d}>Last {d} days</option>)}
        </select>
        <span class="muted">{s.decisions} decisions · {s.methods.withdraw || 0} withdrawals · {s.methods.embed || 0} embed opt-ins · GPC {s.gpcShare}%</span>
      </div>
      <div class="bars" data-testid="stats">
        {bars.map(([l, v]) => (
          <div class="bar"><span>{l}</span><div><i style={{ width: `${v}%` }} /></div><b>{v}%</b></div>
        ))}
      </div>
      <h3>Opt-in per category</h3>
      <div class="bars">
        {OPTIONAL_CATEGORIES.map((c) => (
          <div class="bar"><span>{c}</span><div><i style={{ width: `${s.categoryOptIn[c] || 0}%` }} /></div><b>{s.categoryOptIn[c] || 0}%</b></div>
        ))}
      </div>
      <p class="muted">Aggregates only – no identifiers. Rates are per recorded decision (accept/reject/custom).</p>
    </div>
  );
}
