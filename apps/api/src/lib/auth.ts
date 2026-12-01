import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { authCookieName } from "@trademind/shared/auth-constants";
import { billingEnabled } from "./billing/config";
import { ENTITLED_SQL } from "./billing/entitlement";
import { getPool } from "./market-data-store";

export { authCookieName };

export type AuthUser = {
  id: string;
  email: string;
  role: "user" | "admin";
  plan: "free" | "pro";
  /** When the free Pro trial ends (ISO time), if the account has had one. */
  trialEndsAt?: string | null;
};

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function loginRateLimitKey(email: string, ip: string) {
  return createHash("sha256")
    .update(`${email.toLowerCase()}\0${ip}`)
    .digest("hex");
}

export function legacyPaperSessionId(value: string | undefined) {
  if (!value) return null;
  const secret =
    process.env.PAPER_SESSION_SECRET ?? process.env.MARKET_DATA_INGEST_SECRET;
  if (!secret) return null;

  const [id, signature, ...extra] = value.split(".");
  if (
    extra.length ||
    !id ||
    !signature ||
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) {
    return null;
  }
  const expected = createHmac("sha256", secret).update(id).digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
    ? id
    : null;
}

export async function recordLoginAttempt(key: string) {
  const result = await getPool().query<{ attempts: number }>(
    `INSERT INTO auth_login_attempts (fingerprint, attempts, window_started_at)
     VALUES ($1, 1, now())
     ON CONFLICT (fingerprint) DO UPDATE SET
       attempts = CASE
         WHEN auth_login_attempts.window_started_at < now() - interval '15 minutes'
           THEN 1
         ELSE auth_login_attempts.attempts + 1
       END,
       window_started_at = CASE
         WHEN auth_login_attempts.window_started_at < now() - interval '15 minutes'
           THEN now()
         ELSE auth_login_attempts.window_started_at
       END
     RETURNING attempts`,
    [key],
  );
  return Number(result.rows[0]?.attempts ?? 1);
}

export async function clearLoginAttempts(key: string) {
  await getPool().query(
    "DELETE FROM auth_login_attempts WHERE fingerprint = $1",
    [key],
  );
}

export async function createAuthSession(userId: string, remember: boolean) {
  const token = randomBytes(32).toString("base64url");
  const maxAgeSeconds = remember ? 30 * 24 * 60 * 60 : 12 * 60 * 60;
  await getPool().query("DELETE FROM auth_sessions WHERE expires_at < now()");
  await getPool().query(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
    [tokenHash(token), userId, maxAgeSeconds],
  );
  return { token, maxAgeSeconds };
}

/**
 * The query that turns a session token into a user. With billing on, a user is
 * Pro if their account was upgraded by hand or they hold a paid subscription;
 * with billing off, only the account's own plan counts and the billing tables
 * are never read.
 */
export function sessionUserSql(billingOn: boolean) {
  // A running free trial counts as Pro either way.
  const plan = billingOn
    ? `CASE WHEN users.plan = 'pro' OR users.trial_ends_at > now() OR EXISTS (
              SELECT 1 FROM billing_subscriptions AS s
              WHERE s.user_id = users.id AND ${ENTITLED_SQL}
            ) THEN 'pro' ELSE 'free' END`
    : "CASE WHEN users.plan = 'pro' OR users.trial_ends_at > now() THEN 'pro' ELSE users.plan END";
  return `SELECT users.id, users.email, users.role, ${plan} AS plan,
            to_char(users.trial_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "trialEndsAt"
     FROM auth_sessions AS sessions
     JOIN auth_users AS users ON users.id = sessions.user_id
     WHERE sessions.token_hash = $1
       AND sessions.expires_at > now()
       AND users.is_active = true
       AND users.email_verified_at IS NOT NULL`;
}

export async function getAuthenticatedUser(
  token: string | undefined,
): Promise<AuthUser | null> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;

  const result = await getPool().query<AuthUser>(
    sessionUserSql(billingEnabled()),
    [tokenHash(token)],
  );
  return result.rows[0] ?? null;
}

export async function revokeAuthSession(token: string | undefined) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return;
  await getPool().query(
    "DELETE FROM auth_sessions WHERE token_hash = $1",
    [tokenHash(token)],
  );
}

export function unauthorizedResponse() {
  return Response.json({ error: "Sign in is required." }, { status: 401 });
}
