import { BRAND_NAME } from "@trademind/shared/brand";
// Sends account emails (verification and password reset) through Resend's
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

export type EmailMessage = { to: string; subject: string; text: string; html: string };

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

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function layout(heading: string, intro: string, buttonText: string, link: string, footer: string) {
  const safeLink = escapeHtml(link);
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#0b0e16;font-family:Arial,sans-serif;color:#e2e8f0">
<div style="max-width:480px;margin:0 auto;background:#111827;border-radius:12px;padding:28px">
<h1 style="font-size:20px;margin:0 0 12px;color:#f1f5f9">${escapeHtml(heading)}</h1>
<p style="font-size:14px;line-height:1.6;margin:0 0 20px;color:#cbd5e1">${escapeHtml(intro)}</p>
<p style="margin:0 0 20px"><a href="${safeLink}" style="display:inline-block;background:#67e8f9;color:#0b0e16;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">${escapeHtml(buttonText)}</a></p>
<p style="font-size:12px;line-height:1.6;margin:0 0 8px;color:#94a3b8">If the button does not work, copy this address into your browser:<br>${safeLink}</p>
<p style="font-size:12px;line-height:1.6;margin:16px 0 0;color:#94a3b8">${escapeHtml(footer)}</p>
</div></body></html>`;
  const text = `${heading}\n\n${intro}\n\n${buttonText}: ${link}\n\n${footer}\n`;
  return { html, text };
}

export function verificationEmail(to: string, link: string): EmailMessage {
  const { html, text } = layout(
    "Confirm your email address",
    `Welcome to ${BRAND_NAME}. Confirm your email address to finish creating your account. This link works once and expires in 24 hours.`,
    "Confirm my email",
    link,
    "If you did not create this account, you can ignore this email and nothing will happen.",
  );
  return { to, subject: `Confirm your ${BRAND_NAME} email address`, text, html };
}

export function passwordResetEmail(to: string, link: string): EmailMessage {
  const { html, text } = layout(
    "Reset your password",
    `We received a request to reset your ${BRAND_NAME} password. This link works once and expires in 1 hour. After resetting, you will be signed out everywhere.`,
    "Choose a new password",
    link,
    "If you did not ask for this, ignore this email. Your password will not change.",
  );
  return { to, subject: `Reset your ${BRAND_NAME} password`, text, html };
}

export function reactivationEmail(to: string, link: string): EmailMessage {
  const { html, text } = layout(
    "Reactivate your account",
    `You deactivated your ${BRAND_NAME} account. Reactivating it restores your access, with your saved strategies and test history exactly as you left them. This link works once and expires in 24 hours.`,
    "Reactivate my account",
    link,
    "If you did not ask for this, ignore this email. Your account stays deactivated.",
  );
  return { to, subject: `Reactivate your ${BRAND_NAME} account`, text, html };
}

/**
 * Sends one email. Returns whether it was actually delivered to the provider
 * (false only in development, where it is logged instead).
 */
export async function sendEmail(
  message: EmailMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<{ delivered: boolean }> {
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
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    // The provider's response can echo addresses and keys, so it is not logged or returned.
    throw new Error(`The email service rejected the message (HTTP ${response.status}).`);
  }
  return { delivered: true };
}
