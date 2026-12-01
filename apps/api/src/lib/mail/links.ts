// Signed unsubscribe links. The token names the user and the email category
// ("all" for everything non-essential) and is signed so it cannot be forged
// or edited to unsubscribe someone else. Tokens do not expire: an unsubscribe
// link in an old email must keep working.
//
// Environment: EMAIL_LINK_SECRET (any long random string). Required in production.

import { createHmac, timingSafeEqual } from "node:crypto";
import { siteUrl } from "../email";

export const UNSUBSCRIBE_CATEGORIES = ["trade_alerts", "product_updates", "marketing", "community_digest", "all"] as const;
export type UnsubscribeCategory = (typeof UNSUBSCRIBE_CATEGORIES)[number];

function secret(env: NodeJS.ProcessEnv = process.env) {
  const value = env.EMAIL_LINK_SECRET?.trim();
  if (value) return value;
  if (env.NODE_ENV === "production") throw new Error("EMAIL_LINK_SECRET is not set, so unsubscribe links cannot be signed.");
  return "development-only-email-link-secret";
}

const sign = (payload: string, env?: NodeJS.ProcessEnv) => createHmac("sha256", secret(env)).update(payload).digest("base64url");

export function unsubscribeToken(userId: string, category: UnsubscribeCategory, env?: NodeJS.ProcessEnv) {
  const payload = `${userId}.${category}`;
  return `${payload}.${sign(payload, env)}`;
}

export function verifyUnsubscribeToken(token: string, env?: NodeJS.ProcessEnv): { userId: string; category: UnsubscribeCategory } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, category, signature] = parts;
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !(UNSUBSCRIBE_CATEGORIES as readonly string[]).includes(category)) return null;
  const expected = Buffer.from(sign(`${userId}.${category}`, env));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  return { userId, category: category as UnsubscribeCategory };
}

/** The page a person lands on from the email footer. */
export function unsubscribePageUrl(userId: string, category: UnsubscribeCategory) {
  return `${siteUrl()}/unsubscribe?${new URLSearchParams({ token: unsubscribeToken(userId, category) })}`;
}

/** The RFC 8058 one-click endpoint mail apps call directly. */
export function oneClickUnsubscribeUrl(userId: string, category: UnsubscribeCategory) {
  return `${siteUrl()}/api/email/unsubscribe?${new URLSearchParams({ token: unsubscribeToken(userId, category) })}`;
}

export function preferencesUrl() {
  return `${siteUrl()}/settings#notifications`;
}
