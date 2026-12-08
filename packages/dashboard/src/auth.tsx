import { useState } from "preact/hooks";
import { ApiError, get, post } from "./api";
import { go } from "./router";

function Field(p: { label: string; type?: "text" | "email" | "password"; value: string; onInput: (v: string) => void; autocomplete?: string; name: string; hint?: string }) {
  return (
    <label class="field">
      <span>{p.label}</span>
      <input name={p.name} type={(p.type || "text") as "text"} value={p.value} autocomplete={p.autocomplete as never} required onInput={(e) => p.onInput((e.target as HTMLInputElement).value)} />
      {p.hint && <small>{p.hint}</small>}
    </label>
  );
}

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: Event) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = await post<{ twoFactorRedirect?: boolean }>("/api/auth/sign-in/email", { email, password });
      if (r.twoFactorRedirect) go("/2fa");
      else onDone();
    } catch (x) {
      setErr(x instanceof ApiError && x.status === 403 ? "Please verify your e-mail address first (check your inbox)." : x instanceof ApiError && x.status === 429 ? "Too many attempts – wait a minute." : "Invalid e-mail or password.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form class="card auth" onSubmit={submit}>
      <h1>Sign in</h1>
      <Field name="email" label="E-mail" type="email" autocomplete="username" value={email} onInput={setEmail} />
      <Field name="password" label="Password" type="password" autocomplete="current-password" value={password} onInput={setPassword} />
      {err && <p class="error" role="alert">{err}</p>}
      <button class="primary" disabled={busy}>Sign in</button>
      <p class="muted">No account? <a href="#/signup">Create one</a></p>
    </form>
  );
}

export function Signup() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);
  async function submit(e: Event) {
    e.preventDefault();
    setErr("");
    try {
      await post("/api/auth/sign-up/email", { name, email, password, callbackURL: "/admin/" });
      setSent(true);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Sign-up failed");
    }
  }
  if (sent)
    return (
      <div class="card auth" data-testid="verify-sent">
        <h1>Check your inbox</h1>
        <p>We sent a verification link to <b>{email}</b>. Open it to activate your account.</p>
      </div>
    );
  return (
    <form class="card auth" onSubmit={submit}>
      <h1>Create account</h1>
      <Field name="name" label="Name" autocomplete="name" value={name} onInput={setName} />
      <Field name="email" label="E-mail" type="email" autocomplete="username" value={email} onInput={setEmail} />
      <Field name="password" label="Password" type="password" autocomplete="new-password" value={password} onInput={setPassword} hint="At least 12 characters." />
      {err && <p class="error" role="alert">{err}</p>}
      <button class="primary">Create account</button>
      <p class="muted">Have an account? <a href="#/login">Sign in</a></p>
    </form>
  );
}

export function TwoFactor({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: Event) {
    e.preventDefault();
    try {
      await post(backup ? "/api/auth/two-factor/verify-backup-code" : "/api/auth/two-factor/verify-totp", { code: code.trim() });
      onDone();
    } catch {
      setErr("Invalid code.");
    }
  }
  return (
    <form class="card auth" onSubmit={submit}>
      <h1>Two-factor authentication</h1>
      <Field name="code" label={backup ? "Backup code" : "6-digit code from your authenticator app"} autocomplete="one-time-code" value={code} onInput={setCode} />
      {err && <p class="error" role="alert">{err}</p>}
      <button class="primary">Verify</button>
      <button type="button" class="link" onClick={() => setBackup(!backup)}>{backup ? "Use authenticator code" : "Use a backup code"}</button>
    </form>
  );
}

export function AcceptInvite({ id, onDone }: { id: string; onDone: () => void }) {
  const [msg, setMsg] = useState("");
  async function accept() {
    try {
      await post("/api/auth/organization/accept-invitation", { invitationId: id });
      onDone();
      go("/");
    } catch (x) {
      setMsg(x instanceof Error ? x.message : "Could not accept invitation");
    }
  }
  return (
    <div class="card auth">
      <h1>Invitation</h1>
      <p>You were invited to join an organization on gledach CMP.</p>
      {msg && <p class="error">{msg}</p>}
      <button class="primary" onClick={accept}>Accept invitation</button>
    </div>
  );
}

export async function signOut() {
  await post("/api/auth/sign-out", {}).catch(() => undefined);
  location.hash = "#/login";
  location.reload();
}

export async function getSession(): Promise<{ user: { email: string; twoFactorEnabled?: boolean } } | null> {
  return get("/api/auth/get-session");
}
