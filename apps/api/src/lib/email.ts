import { BRAND_NAME } from "@trademind/shared/brand";
import { renderEmail } from "@trademind/shared/email/templates";
// Sends email through Resend's
// HTTP API. Configure with RESEND_API_KEY, EMAIL_FROM and NEXT_PUBLIC_SITE_URL.
//
// In development, with no RESEND_API_KEY, the email is printed to the server
// log instead of sent, so signup can be tried locally. In production a missing
// setting is an error: it is better to fail loudly than to send links that
// point at the wrong place or quietly drop mail.

export class EmailConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailConfigError";
  }
}

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Extra headers, such as List-Unsubscribe for non-essential email. */
  headers?: Record<string, string>;
};

const isProduction = () => process.env.NODE_ENV === "production";

/** The public address of the site, used to build links in emails. */
export function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) {
    if (isProduction()) throw new EmailConfigError("NEXT_PUBLIC_SITE_URL is not set, so email links cannot be built.");
    return "http://localhost:3000";
  }
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new EmailConfigError("NEXT_PUBLIC_SITE_URL is not a valid address.");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new EmailConfigError("NEXT_PUBLIC_SITE_URL must start with http:// or https://.");
  }
  if (isProduction() && (url.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new EmailConfigError("NEXT_PUBLIC_SITE_URL must be the public https address of the site in production.");
  }
  return url.origin;
}

/** A link such as https://site/verify-email?token=...; the token is URL-encoded. */
export function buildLink(path: string, token: string) {
  return `${siteUrl()}${path}?${new URLSearchParams({ token })}`;
}

/** An account email (always sent; no unsubscribe) rendered from its template. */
function accountEmail(to: string, template: string, variables: Record<string, unknown>): EmailMessage {
  const rendered = renderEmail(template, variables, {
    brandName: BRAND_NAME,
    siteUrl: siteUrl(),
    recipientEmail: to,
    preferencesUrl: `${siteUrl()}/settings#notifications`,
    unsubscribeUrl: null,
  });
  return { to, subject: rendered.subject, text: rendered.text, html: rendered.html };
}

// The wording lives in email-templates/templates/verify-email and password-reset.
export function verificationEmail(to: string, link: string): EmailMessage {
  return accountEmail(to, "verify-email", { verifyUrl: link, expiresHours: 24 });
}

/** Sent when the team opens an account for someone: their username, plan, and a link to choose a password. */
export function accountInviteEmail(to: string, link: string, details: { username: string; planLine: string }): EmailMessage {
  return accountEmail(to, "account-invite", { setPasswordUrl: link, username: details.username, planLine: details.planLine, expiresIn: "7 days" });
}

export function passwordResetEmail(to: string, link: string): EmailMessage {
  return accountEmail(to, "password-reset", { resetUrl: link, expiresIn: "1 hour" });
}

/**
 * Sends one email. Returns whether it was actually delivered to the provider
 * (false only in development, where it is logged instead).
 */
export async function sendEmail(
  message: EmailMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<{ delivered: boolean; providerId?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey) {
    if (isProduction()) throw new EmailConfigError("RESEND_API_KEY is not set, so email cannot be sent.");
    console.info(`[email not sent: no RESEND_API_KEY]\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`);
    return { delivered: false };
  }
  if (!from) throw new EmailConfigError(`EMAIL_FROM is not set (for example: ${BRAND_NAME} <no-reply@yourdomain.com>).`);

  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html,
      ...(message.headers ? { headers: message.headers } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    // The provider's response can echo addresses and keys, so it is not logged or returned.
    throw new Error(`The email service rejected the message (HTTP ${response.status}).`);
  }
  const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
  return typeof body?.id === "string" ? { delivered: true, providerId: body.id } : { delivered: true };
}
