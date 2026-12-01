// cTrader's OAuth sign-in: the user approves CorraTrade in Spotware's window,
// Spotware redirects back with a code, and the code is exchanged for tokens.
// The `state` parameter is signed so a callback cannot be forged or replayed
// onto another user's account.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { siteUrl } from "../email";
import { BrokerError } from "./types";

const AUTHORISE_URL = "https://id.ctrader.com/my/settings/openapi/grantingaccess/";
const TOKEN_URL = "https://openapi.ctrader.com/apps/token";
const STATE_TTL_MS = 10 * 60_000;

const secret = () => process.env.APP_ENCRYPTION_KEY ?? process.env.EMAIL_LINK_SECRET ?? "development-only-oauth-secret";
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

export const redirectUri = () => `${siteUrl()}/api/brokers/ctrader/callback`;

export function authoriseUrl(userId: string, environment: "practice" | "live", nowMs = Date.now()) {
  const clientId = process.env.CTRADER_CLIENT_ID;
  if (!clientId) throw new BrokerError("unavailable", "cTrader is not configured on this server.");
  const payload = `${userId}.${environment}.${nowMs}.${randomBytes(8).toString("hex")}`;
  const state = `${payload}.${sign(payload)}`;
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), scope: "trading", product: "web", state });
  return `${AUTHORISE_URL}?${params.toString()}`;
}

export function verifyState(state: string, userId: string, nowMs = Date.now()): { environment: "practice" | "live" } | null {
  const parts = state.split(".");
  if (parts.length !== 5) return null;
  const [owner, environment, issuedAt, nonce, signature] = parts;
  const expected = Buffer.from(sign(`${owner}.${environment}.${issuedAt}.${nonce}`));
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  if (owner !== userId || (environment !== "practice" && environment !== "live")) return null;
  if (!(nowMs - Number(issuedAt) < STATE_TTL_MS)) return null;
  return { environment };
}

export async function exchangeCode(code: string, fetchImpl: typeof fetch = fetch) {
  const clientId = process.env.CTRADER_CLIENT_ID;
  const clientSecret = process.env.CTRADER_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new BrokerError("unavailable", "cTrader is not configured on this server.");
  const params = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), client_id: clientId, client_secret: clientSecret });
  const response = await fetchImpl(`${TOKEN_URL}?${params.toString()}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  const body = (await response.json().catch(() => ({}))) as { accessToken?: string; access_token?: string; refreshToken?: string; refresh_token?: string; errorCode?: string };
  const accessToken = body.accessToken ?? body.access_token;
  if (!response.ok || !accessToken) throw new BrokerError("auth", `cTrader did not issue a token${body.errorCode ? ` (${body.errorCode})` : ""}.`);
  return { accessToken, refreshToken: body.refreshToken ?? body.refresh_token ?? "" };
}
