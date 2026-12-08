/**
 * Outgoing transactional mail (verification, password reset, invitations) behind a small interface.
 *
 * Transports (MAIL_TRANSPORT var):
 *  - "none"        (default) drop the message. Sign-up still works, but nobody can verify → only for setup.
 *  - "dev-outbox"  store the message in D1 table `dev_outbox` and expose it on GET /admin/api/dev/outbox.
 *                  LOCAL DEVELOPMENT AND TESTS ONLY – never set this in production.
 * Production plan: Cloudflare Email Service / an EU mail provider (e.g. via MailChannels-free SMTP relay
 * in the EU) implemented as another transport. See docs/admin-auth.md.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  kind: "verify-email" | "reset-password" | "invitation" | "other";
  /** The action link (verification/reset/invitation). */
  url?: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

export interface MailEnv {
  DB: D1Database;
  MAIL_TRANSPORT?: string;
}

export function createMailer(env: MailEnv): Mailer {
  if (env.MAIL_TRANSPORT === "dev-outbox") {
    return {
      async send(msg) {
        await env.DB.prepare("INSERT INTO dev_outbox (at, recipient, subject, kind, body, url) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(new Date().toISOString(), msg.to, msg.subject, msg.kind, msg.text, msg.url ?? null)
          .run();
      },
    };
  }
  return { async send() {} };
}
