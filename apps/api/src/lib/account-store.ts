import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";
import { TRIAL_DAYS } from "./signup-guard";

type Db = Pick<PoolClient, "query">;

export type TokenPurpose = "verify_email" | "reset_password" | "set_password";

export const TOKEN_LIFETIME_HOURS: Record<TokenPurpose, number> = {
  verify_email: 24,
  reset_password: 1,
  // An invitation from the team (an account opened for someone): a week to act on it.
  set_password: 7 * 24,
};

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

/** Returns a message the user can act on, or null when the password is acceptable. */
export function checkPassword(password: unknown, email?: string): string | null {
  if (typeof password !== "string") return "Enter a password.";
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  if (email && password.toLowerCase() === email.toLowerCase()) {
    return "Your password cannot be your email address.";
  }
  if (new Set(password).size < 4) return "Choose a less repetitive password.";
  return null;
}

/** Why a correct password must still not start a session, or null if it may. */
export function loginBlockReason(user: { email_verified_at: Date | null }): "EMAIL_NOT_VERIFIED" | null {
  return user.email_verified_at === null ? "EMAIL_NOT_VERIFIED" : null;
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Hashed key for rate limiting by scope (signup, forgot...) and who is asking. */
export function rateLimitKey(scope: string, ...parts: string[]) {
  return createHash("sha256").update(`${scope}\0${parts.join("\0")}`).digest("hex");
}

/**
 * Creates an unverified Free account. Returns null when the email is already
 * registered, so callers can answer identically either way.
 */
export async function createAccount(
  email: string,
  passwordHash: string,
  consentOrDb?: { termsVersion: string; privacyVersion: string } | Db,
  dbArg?: Db,
): Promise<{ id: string } | null> {
  const consent =
    consentOrDb && "termsVersion" in consentOrDb
      ? consentOrDb
      : undefined;
  const db =
    consentOrDb && "query" in consentOrDb
      ? consentOrDb as Db
      : dbArg ?? getPool();
  const result = await db.query<{ id: string }>(
    `INSERT INTO auth_users (
       email, password_hash, terms_version, privacy_version, consented_at
     )
     -- $3 is typed: Postgres cannot infer a parameter's type inside IS NULL.
     VALUES ($1, $2, $3::text, $4::text, CASE WHEN $3::text IS NULL THEN NULL ELSE now() END)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [
      email,
      passwordHash,
      consent?.termsVersion ?? null,
      consent?.privacyVersion ?? null,
    ],
  );
  return result.rows[0] ?? null;
}

export type AccountRow = {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
  isActive: boolean;
};

export async function findAccountByEmail(email: string, db: Db = getPool()): Promise<AccountRow | null> {
  const result = await db.query<{
    id: string;
    email: string;
    email_verified_at: Date | null;
    is_active: boolean;
  }>(
    "SELECT id, email, email_verified_at, is_active FROM auth_users WHERE email = $1",
    [email],
  );
  const row = result.rows[0];
  return row
    ? { id: row.id, email: row.email, emailVerifiedAt: row.email_verified_at, isActive: row.is_active }
    : null;
}

/**
 * Issues a fresh token for a purpose. Earlier unused tokens for the same
 * purpose are retired, so only the newest emailed link works.
 */
export async function issueToken(userId: string, purpose: TokenPurpose, db: Db = getPool()) {
  const token = randomBytes(32).toString("base64url");
  await db.query(
    `UPDATE auth_email_tokens SET used_at = now()
     WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
    [userId, purpose],
  );
  await db.query(
    `INSERT INTO auth_email_tokens (token_hash, user_id, purpose, expires_at)
     VALUES ($1, $2, $3, now() + ($4 * interval '1 hour'))`,
    [hashToken(token), userId, purpose, TOKEN_LIFETIME_HOURS[purpose]],
  );
  return token;
}

/**
 * Atomically spends a token: it must exist, match the purpose, be unused and
 * unexpired. Returns the user it belongs to, or null.
 */
export async function consumeToken(
  token: unknown,
  purpose: TokenPurpose,
  db: Db = getPool(),
): Promise<string | null> {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
  const result = await db.query<{ user_id: string }>(
    `UPDATE auth_email_tokens SET used_at = now()
     WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
     RETURNING user_id`,
    [hashToken(token), purpose],
  );
  return result.rows[0]?.user_id ?? null;
}

/** Marks the email verified. Returns false if the token is invalid, used or expired. */
export async function verifyEmail(token: unknown, db: Db = getPool()) {
  const userId = await consumeToken(token, "verify_email", db);
  if (!userId) return false;
  // Confirming the address starts the free Pro trial, once, if the device
  // the account was opened on had not had one.
  await db.query(
    `UPDATE auth_users
        SET email_verified_at = COALESCE(email_verified_at, now()),
            trial_ends_at = CASE WHEN trial_eligible AND trial_ends_at IS NULL
                                 THEN now() + make_interval(days => $2) ELSE trial_ends_at END
      WHERE id = $1`,
    [userId, TRIAL_DAYS],
  );
  return true;
}

/**
 * Sets a new password from a reset token. The user is signed out everywhere,
 * because whoever holds an old session may be the reason for the reset. The
 * address is treated as verified, since the user just proved they own it.
 */
export async function resetPassword(
  token: unknown,
  passwordHash: string,
  client?: Db,
): Promise<boolean> {
  const owned = client ?? (await getPool().connect());
  try {
    await owned.query("BEGIN");
    // A reset link, or the invitation link of an account the team opened.
    const userId = (await consumeToken(token, "reset_password", owned)) ?? (await consumeToken(token, "set_password", owned));
    if (!userId) {
      await owned.query("ROLLBACK");
      return false;
    }
    await owned.query(
      `UPDATE auth_users
       SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, now())
       WHERE id = $1 AND is_active = true`,
      [userId, passwordHash],
    );
    await owned.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
    // Any other reset or invitation link still in an old email stops working too.
    await owned.query(
      "UPDATE auth_email_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL AND purpose IN ('reset_password', 'set_password')",
      [userId],
    );
    await owned.query("COMMIT");
    return true;
  } catch (error) {
    try {
      await owned.query("ROLLBACK");
    } catch {
      // The connection is already unusable; the original error matters more.
    }
    throw error;
  } finally {
    if (!client) (owned as PoolClient).release();
  }
}

/** Refused: deleting this account would leave nobody who can run the admin console. */
export class LastOwnerError extends Error {
  constructor() {
    super("This is the only owner account, so it cannot be deleted. Make another account the owner first.");
  }
}

/** Permanently removes a user's account and all account-owned database rows. */
export async function deleteAccount(userId: string, client?: Db): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const owned = client ?? (await getPool().connect());
  try {
    await owned.query("BEGIN");
    // The last owner cannot be deleted (locks the owner rows so two owners
    // deleting themselves at once cannot both succeed).
    const owners = await owned.query<{ id: string }>("SELECT id FROM auth_users WHERE role = 'superadmin' AND is_active = true FOR UPDATE");
    if (owners.rows.length === 1 && owners.rows[0].id === userId) throw new LastOwnerError();
    await owned.query(
      "DELETE FROM paper_trades WHERE session_id = $1",
      [userId],
    );
    const deleted = await owned.query(
      "DELETE FROM auth_users WHERE id = $1 RETURNING id",
      [userId],
    );
    await owned.query("COMMIT");
    return deleted.rows.length === 1;
  } catch (error) {
    try {
      await owned.query("ROLLBACK");
    } catch {
      // The connection is already unusable; the original error matters more.
    }
    throw error;
  } finally {
    if (!client) (owned as PoolClient).release();
  }
}
