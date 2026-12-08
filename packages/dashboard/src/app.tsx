import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { ApiError, get, orgApi, post, type Me, type Org, type Site } from "./api";
import { AcceptInvite, getSession, Login, signOut, Signup, TwoFactor } from "./auth";
import { fmtDate, parseOrigins, ROLES, slugify } from "./lib";
import { go, useRoute } from "./router";
import { SiteView } from "./site";

const ORG_KEY = "gledach-cmp.org";

function App() {
  const route = useRoute();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [orgId, setOrgId] = useState(localStorage.getItem(ORG_KEY) || "");

  async function refresh() {
    try {
      const m = await get<Me>("/admin/api/me");
      setMe(m);
      if (!m.organizations.some((o) => o.id === orgId)) setOrgId(m.organizations[0]?.id || "");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else throw e;
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (orgId) localStorage.setItem(ORG_KEY, orgId);
  }, [orgId]);

  const [r0, r1, r2] = route;
  if (me === undefined) return <p class="center muted">Loading…</p>;
  if (!me) {
    if (r0 === "signup") return <Shell><Signup /></Shell>;
    if (r0 === "2fa") return <Shell><TwoFactor onDone={() => { go(r1 === "invite" ? "/" : "/"); refresh(); }} /></Shell>;
    return <Shell><Login onDone={() => { refresh(); if (r0 === "login" || r0 === "signup") go("/"); }} /></Shell>;
  }
  if (r0 === "invite" && r1) return <Shell me={me}><AcceptInvite id={r1} onDone={refresh} /></Shell>;
  const org = me.organizations.find((o) => o.id === orgId);
  let body;
  if (r0 === "account") body = <Account email={me.user.email} />;
  else if (r0 === "new-org" || !org) body = <NewOrg first={!org} onCreated={async (id) => { setOrgId(id); await refresh(); go("/"); }} />;
  else if (r0 === "members") body = <Members org={org} />;
  else if (r0 === "sites" && r1) body = <SiteView key={`${org.id}/${r1}`} org={org} siteId={r1} tab={r2 || "general"} />;
  else body = <Sites org={org} />;
  return (
    <Shell me={me} org={org} orgs={me.organizations} onOrg={(id) => { setOrgId(id); go("/"); }}>
      {body}
    </Shell>
  );
}

function Shell(p: { me?: Me; org?: Org; orgs?: Org[]; onOrg?: (id: string) => void; children: unknown }) {
  return (
    <>
      <header class="top">
        <a class="brand" href="#/">gledach <b>CMP</b></a>
        {p.me && (
          <nav>
            {p.orgs && p.orgs.length > 0 && (
              <select aria-label="Organization" data-testid="org-switch" value={p.org?.id} onChange={(e) => p.onOrg!((e.target as HTMLSelectElement).value)}>
                {p.orgs.map((o) => <option value={o.id}>{o.name} ({o.role})</option>)}
              </select>
            )}
            <a href="#/">Sites</a>
            {p.org && <a href="#/members">Team</a>}
            <a href="#/new-org">+ Organization</a>
            <a href="#/account">{p.me.user.email}</a>
            <button class="link" onClick={signOut}>Sign out</button>
          </nav>
        )}
      </header>
      <main>{p.children as never}</main>
      <footer class="muted">gledach CMP – software supports GDPR/TDDDG compliance but is not legal advice.</footer>
    </>
  );
}

function Sites({ org }: { org: Org }) {
  const [sites, setSites] = useState<Site[] | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    get<{ sites: Site[] }>(`${orgApi(org.id)}/sites`).then((r) => setSites(r.sites));
  }, [org.id]);
  return (
    <section>
      <div class="titlebar">
        <h1>Sites</h1>
        {org.permissions.includes("site:create") && <button class="primary" data-testid="new-site" onClick={() => setCreating(true)}>New site</button>}
      </div>
      {creating && <NewSite org={org} onCancel={() => setCreating(false)} />}
      {sites && !sites.length && <p class="muted">No sites yet.</p>}
      <ul class="cards">
        {sites?.map((s) => (
          <li class="card">
            <a href={`#/sites/${s.id}/general`}><h2>{s.name}</h2></a>
            <p class="muted"><code>{s.id}</code> · config v{s.configVersion} · policy v{s.policyVersion}</p>
            <p>{s.allowedOrigins.join(", ") || <i>no origins</i>}</p>
            <p class="muted">{s.consents30d ?? 0} consent records (30 days) · published {fmtDate(s.publishedAt)}</p>
            {s.unpublishedChanges && <span class="pill warn">unpublished changes</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewSite({ org, onCancel }: { org: Org; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [origins, setOrigins] = useState("");
  const [err, setErr] = useState("");
  async function submit(e: Event) {
    e.preventDefault();
    try {
      const siteId = id || slugify(name);
      await post(`${orgApi(org.id)}/sites`, { id: siteId, name, allowedOrigins: parseOrigins(origins), config: { privacyUrl: "/datenschutz", imprintUrl: "/impressum" } });
      go(`/sites/${siteId}/general`);
    } catch (x) {
      setErr((x as Error).message);
    }
  }
  return (
    <form class="card" onSubmit={submit} data-testid="new-site-form">
      <h2>New site</h2>
      <label class="field"><span>Name</span><input name="name" required value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <label class="field"><span>Site ID</span><input name="id" placeholder={slugify(name) || "my-shop"} value={id} onInput={(e) => setId((e.target as HTMLInputElement).value)} /><small>Used in the embed snippet (a-z, 0-9, -).</small></label>
      <label class="field"><span>Allowed origins</span><input name="origins" placeholder="https://www.example.de" value={origins} onInput={(e) => setOrigins((e.target as HTMLInputElement).value)} /></label>
      {err && <p class="error" role="alert">{err}</p>}
      <div class="row"><button class="primary">Create</button><button type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function NewOrg({ first, onCreated }: { first: boolean; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  async function submit(e: Event) {
    e.preventDefault();
    try {
      const o = await post<{ id: string }>("/api/auth/organization/create", { name, slug: `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}` });
      onCreated(o.id);
    } catch (x) {
      setErr((x as Error).message);
    }
  }
  return (
    <form class="card auth" onSubmit={submit}>
      <h1>{first ? "Create your organization" : "New organization"}</h1>
      <p class="muted">Organizations own sites. Invite your team or clients with roles owner, admin, editor or viewer.</p>
      <label class="field"><span>Organization name</span><input name="orgName" required value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      {err && <p class="error" role="alert">{err}</p>}
      <button class="primary">Create organization</button>
    </form>
  );
}

interface Member { id: string; role: string; user: { email: string; name: string } }
interface Invitation { id: string; email: string; role: string; status: string; expiresAt: string }

function Members({ org }: { org: Org }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [msg, setMsg] = useState("");
  const manage = org.permissions.includes("member:create");
  async function load() {
    const m = await get<{ members: Member[] }>(`/api/auth/organization/list-members?organizationId=${encodeURIComponent(org.id)}`);
    setMembers(m.members);
    if (manage) setInvites((await get<Invitation[]>(`/api/auth/organization/list-invitations?organizationId=${encodeURIComponent(org.id)}`)).filter((i) => i.status === "pending"));
  }
  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [org.id]);
  const act = (f: () => Promise<unknown>) => f().then(load).catch((e: Error) => setMsg(e.message));
  return (
    <section>
      <h1>Team – {org.name}</h1>
      {msg && <p class="error">{msg}</p>}
      <table class="grid card">
        <thead><tr><th>Member</th><th>Role</th><th /></tr></thead>
        <tbody>
          {members.map((m) => (
            <tr>
              <td>{m.user.name} <span class="muted">{m.user.email}</span></td>
              <td>
                {manage && m.role !== "owner" ? (
                  <select aria-label={`Role of ${m.user.email}`} value={m.role} onChange={(e) => act(() => post("/api/auth/organization/update-member-role", { memberId: m.id, role: (e.target as HTMLSelectElement).value, organizationId: org.id }))}>
                    {ROLES.filter((r) => r !== "owner" || org.role === "owner").map((r) => <option value={r}>{r}</option>)}
                  </select>
                ) : (
                  m.role
                )}
              </td>
              <td>{manage && m.role !== "owner" && <button class="link" onClick={() => act(() => post("/api/auth/organization/remove-member", { memberIdOrEmail: m.id, organizationId: org.id }))}>Remove</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {manage && (
        <form class="card" onSubmit={(e) => { e.preventDefault(); act(() => post("/api/auth/organization/invite-member", { email, role, organizationId: org.id })).then(() => setEmail("")); }}>
          <h2>Invite</h2>
          <div class="row">
            <label class="field grow"><span>E-mail</span><input type="email" name="inviteEmail" required value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
            <label class="field"><span>Role</span><select name="inviteRole" value={role} onChange={(e) => setRole((e.target as HTMLSelectElement).value)}>{ROLES.filter((r) => r !== "owner").map((r) => <option value={r}>{r}</option>)}</select></label>
            <button class="primary">Send invitation</button>
          </div>
          <p class="muted">editor: edit texts, services, theme and publish · viewer: read stats and logs · admin: also manage team and sites.</p>
          {invites.length > 0 && (
            <ul>{invites.map((i) => <li>{i.email} ({i.role}) – expires {fmtDate(i.expiresAt)} <button class="link" type="button" onClick={() => act(() => post("/api/auth/organization/cancel-invitation", { invitationId: i.id }))}>Cancel</button></li>)}</ul>
          )}
        </form>
      )}
    </section>
  );
}

function Account({ email }: { email: string }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    getSession().then((s) => setEnabled(!!s?.user.twoFactorEnabled));
  }, []);
  async function enable(e: Event) {
    e.preventDefault();
    try {
      setSetup(await post("/api/auth/two-factor/enable", { password }));
      setPassword("");
    } catch (x) {
      setMsg((x as Error).message);
    }
  }
  async function verify(e: Event) {
    e.preventDefault();
    try {
      await post("/api/auth/two-factor/verify-totp", { code });
      setSetup(null);
      setEnabled(true);
      setMsg("Two-factor authentication is on.");
    } catch {
      setMsg("Invalid code – try again.");
    }
  }
  async function disable(e: Event) {
    e.preventDefault();
    try {
      await post("/api/auth/two-factor/disable", { password });
      setEnabled(false);
      setPassword("");
      setMsg("Two-factor authentication is off.");
    } catch (x) {
      setMsg((x as Error).message);
    }
  }
  const secret = setup ? new URL(setup.totpURI).searchParams.get("secret") : "";
  return (
    <section class="card auth">
      <h1>Account</h1>
      <p>{email}</p>
      <h2>Two-factor authentication (TOTP)</h2>
      {msg && <p role="status">{msg}</p>}
      {setup ? (
        <form onSubmit={verify}>
          <p>Add this key to your authenticator app (manual entry), then enter the current code:</p>
          <pre class="code" data-testid="totp-secret">{secret}</pre>
          <details><summary>otpauth URI</summary><pre class="code">{setup.totpURI}</pre></details>
          <p>Backup codes (store them safely, shown once):</p>
          <pre class="code">{setup.backupCodes.join("\n")}</pre>
          <label class="field"><span>Code</span><input name="totp" autocomplete="one-time-code" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} /></label>
          <button class="primary">Confirm</button>
        </form>
      ) : (
        <form onSubmit={enabled ? disable : enable}>
          <p class="muted">Status: {enabled ? "on" : "off"}</p>
          <label class="field"><span>Confirm with your password</span><input type="password" name="password" autocomplete="current-password" required value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} /></label>
          <button class={enabled ? "danger" : "primary"}>{enabled ? "Disable 2FA" : "Enable 2FA"}</button>
        </form>
      )}
    </section>
  );
}

render(<App />, document.getElementById("app")!);
