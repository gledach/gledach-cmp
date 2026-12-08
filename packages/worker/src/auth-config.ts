/**
 * Better Auth (https://www.better-auth.com) – dashboard login, sessions, organizations (multi-tenant
 * teams) with RBAC, optional TOTP 2FA, rate-limited auth endpoints. All data lives in the same
 * EU-jurisdiction D1 database: Better Auth's built-in Kysely D1 dialect is used when the D1 binding is
 * passed directly as `database`. Schema: migrations/0002_auth.sql (generated, see scripts/gen-auth-schema.mjs).
 */
import { betterAuth } from "better-auth";
import { organization, twoFactor } from "better-auth/plugins";
import { createMailer, type MailEnv } from "./mailer";
import { ac, roles } from "./permissions";

export interface AuthConfigEnv extends MailEnv {
  BETTER_AUTH_SECRET?: string;
  /** Public origin of the Worker, e.g. https://cmp.gledach.de (required in production). */
  BETTER_AUTH_URL?: string;
  /** "true" → only invited e-mail addresses may sign up (first account: set before inviting!). */
  INVITE_ONLY?: string;
  /** Comma-separated e-mails allowed to create organizations; empty = every verified user. */
  ORG_CREATORS?: string;
  /** Sign-in attempts per IP per minute (default 5). Only raised for local e2e runs. */
  AUTH_SIGNIN_LIMIT?: string;
}

const PATH = "/api/auth";

export function authOptions(env: AuthConfigEnv) {
  const mailer = createMailer(env);
  const signInMax = Math.min(Math.max(parseInt(env.AUTH_SIGNIN_LIMIT || "5", 10) || 5, 1), 100);
  const orgCreators = (env.ORG_CREATORS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    appName: "gledach CMP",
    basePath: PATH,
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url }: { user: { email: string }; url: string }) {
        await mailer.send({ to: user.email, kind: "reset-password", url, subject: "Reset your gledach CMP password", text: `Reset your password: ${url}\n\nIf you did not request this, ignore this e-mail.` });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      async sendVerificationEmail({ user, url }: { user: { email: string }; url: string }) {
        await mailer.send({ to: user.email, kind: "verify-email", url, subject: "Verify your e-mail for gledach CMP", text: `Confirm your e-mail address: ${url}` });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // sliding refresh once a day
      freshAge: 60 * 15,
    },
    rateLimit: {
      enabled: true,
      storage: "database" as const, // per-isolate memory would be useless on Workers
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: signInMax },
        "/sign-up/email": { window: 3600, max: 10 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/send-verification-email": { window: 3600, max: 5 },
        "/two-factor/verify-totp": { window: 60, max: 5 },
        "/two-factor/verify-backup-code": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "gledach",
      // Cookies: HttpOnly + SameSite=Lax by default; Secure on https (forced below when BETTER_AUTH_URL is https).
      useSecureCookies: (env.BETTER_AUTH_URL || "").startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" as const, path: "/" },
      // Only trust the header Cloudflare sets (clients cannot spoof it through Cloudflare).
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    databaseHooks: {
      user: {
        create: {
          async before(user: { email: string }) {
            if (env.INVITE_ONLY !== "true") return;
            const { results } = await env.DB.prepare("SELECT expiresAt FROM invitation WHERE lower(email) = lower(?) AND status = 'pending'").bind(user.email).all<{ expiresAt: string | number }>();
            if (!results.some((r) => new Date(r.expiresAt).getTime() > Date.now())) return false; // abort sign-up
          },
        },
      },
    },
    plugins: [
      organization({
        ac,
        roles,
        creatorRole: "owner",
        allowUserToCreateOrganization: async (user: { email: string; emailVerified?: boolean }) => !!user.emailVerified && (orgCreators.length === 0 || orgCreators.includes(user.email.toLowerCase())),
        invitationExpiresIn: 60 * 60 * 24 * 7,
        requireEmailVerificationOnInvitation: true,
        async sendInvitationEmail(data: { id: string; email: string; role: string; organization: { name: string }; inviter: { user: { email: string } } }) {
          const base = env.BETTER_AUTH_URL || "";
          const url = `${base}/admin/#/invite/${data.id}`;
          await mailer.send({ to: data.email, kind: "invitation", url, subject: `Invitation to ${data.organization.name} (gledach CMP)`, text: `${data.inviter.user.email} invited you as ${data.role} to ${data.organization.name}: ${url}` });
        },
      }),
      twoFactor({ issuer: "gledach CMP", skipVerificationOnEnable: false }),
    ],
  };
}

export function createAuth(env: AuthConfigEnv) {
  return betterAuth(authOptions(env));
}
export type Auth = ReturnType<typeof createAuth>;
export const AUTH_BASE_PATH = PATH;
