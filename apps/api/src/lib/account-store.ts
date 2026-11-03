import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

type Db = Pick<PoolClient, "query">;

export type TokenPurpose = "verify_email" | "reset_password" | "reactivate_account";

export const TOKEN_LIFETIME_HOURS: Record<TokenPurpose, number> = {
  verify_email: 24,
  reset_password: 1,
  reactivate_account: 24,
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

/**
 * What state an inactive account is in. Deactivated by its owner can be undone
 * by them; disabled by the workspace owner cannot, and is never revealed.
 */
export function inactiveReason(user: {
  is_active: boolean;
  deactivated_at: Date | null;
}): "ACCOUNT_DEACTIVATED" | "ACCOUNT_DISABLED" | null {
  if (user.is_active) return null;
  return user.deactivated_at ? "ACCOUNT_DEACTIVATED" : "ACCOUNT_DISABLED";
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
  termsVersion: string,
  db: Db = getPool(),
): Promise<{ id: string } | null> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO auth_users (email, password_hash, terms_accepted_at, terms_version)
     VALUES ($1, $2, now(), $3)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email, passwordHash, termsVersion],
  );
  return result.rows[0] ?? null;
}

export type AccountRow = {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
  isActive: boolean;
  /** Set only when the user deactivated the account themselves. */
  deactivatedAt: Date | null;
};

export async function findAccountByEmail(email: string, db: Db = getPool()): Promise<AccountRow | null> {
  const result = await db.query<{
    id: string;
    email: string;
    email_verified_at: Date | null;
    is_active: boolean;
    deactivated_at: Date | null;
  }>(
    "SELECT id, email, email_verified_at, is_active, deactivated_at FROM auth_users WHERE email = $1",
    [email],
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        email: row.email,
        emailVerifiedAt: row.email_verified_at,
        isActive: row.is_active,
        deactivatedAt: row.deactivated_at,
      }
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
  await db.query(
    `UPDATE auth_users SET email_verified_at = COALESCE(email_verified_at, now())
     WHERE id = $1`,
    [userId],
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
    const userId = await consumeToken(token, "reset_password", owned);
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

/** The stored password hash of an active account, for confirming a sensitive action. */
export async function getPasswordHash(userId: string, db: Db = getPool()): Promise<string | null> {
  const result = await db.query<{ password_hash: string }>(
    "SELECT password_hash FROM auth_users WHERE id = $1 AND is_active = true",
    [userId],
  );
  return result.rows[0]?.password_hash ?? null;
}

/** How many other active administrators there are, so the last one cannot lock everyone out. */
export async function countOtherActiveAdmins(userId: string, db: Db = getPool()): Promise<number> {
  const result = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM auth_users WHERE role = 'admin' AND is_active = true AND id <> $1",
    [userId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Deactivates an account: it can no longer sign in, every session ends, and any
 * emailed link still waiting is cancelled. Nothing is deleted. Returns false if
 * the account was already inactive.
 */
export async function deactivateAccount(userId: string, client?: Db): Promise<boolean> {
  const owned = client ?? (await getPool().connect());
  try {
    await owned.query("BEGIN");
    const updated = await owned.query(
      `UPDATE auth_users SET is_active = false, deactivated_at = now()
       WHERE id = $1 AND is_active = true
       RETURNING id`,
      [userId],
    );
    if ((updated.rowCount ?? 0) === 0) {
      await owned.query("ROLLBACK");
      return false;
    }
    await owned.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
    await owned.query(
      "UPDATE auth_email_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL",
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

/**
 * Brings back an account its owner deactivated, using a one-time emailed token.
 * Accounts disabled by the workspace owner (no deactivation date) are untouched.
 */
export async function reactivateAccount(token: unknown, db: Db = getPool()): Promise<boolean> {
  const userId = await consumeToken(token, "reactivate_account", db);
  if (!userId) return false;
  const result = await db.query(
    `UPDATE auth_users SET is_active = true, deactivated_at = NULL
     WHERE id = $1 AND is_active = false AND deactivated_at IS NOT NULL
     RETURNING id`,
    [userId],
  );
  return (result.rowCount ?? 0) > 0;
}
