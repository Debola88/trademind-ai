// Database side of two-step sign-in: enrolment, verification, backup codes and
// the sign-in challenge. The rules (what counts as a valid code) are in totp.ts.

import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { decryptSecret, encryptSecret } from "../crypto";
import { getPool } from "../market-data-store";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  verifyTotp,
} from "./totp";

type Db = Pick<PoolClient, "query">;

export const CHALLENGE_TTL_SECONDS = 5 * 60;
export const MAX_CHALLENGE_ATTEMPTS = 5;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const secretContext = (userId: string) => `totp:${userId}`;

export type TwoFactorStatus = { enabled: boolean; enabledAt: Date | null; recoveryCodesLeft: number };

export async function getTwoFactorStatus(userId: string, db: Db = getPool()): Promise<TwoFactorStatus> {
  const result = await db.query<{ totp_enabled_at: Date | null; codes_left: string }>(
    `SELECT users.totp_enabled_at,
            (SELECT count(*) FROM auth_recovery_codes AS codes
              WHERE codes.user_id = users.id AND codes.used_at IS NULL) AS codes_left
       FROM auth_users AS users WHERE users.id = $1`,
    [userId],
  );
  const row = result.rows[0];
  return { enabled: Boolean(row?.totp_enabled_at), enabledAt: row?.totp_enabled_at ?? null, recoveryCodesLeft: Number(row?.codes_left ?? 0) };
}

/** Starts enrolment: a new secret is stored as pending until a code from it is confirmed. */
export async function beginEnrollment(userId: string, db: Db = getPool()): Promise<{ secret: string }> {
  const secret = generateTotpSecret();
  await db.query("UPDATE auth_users SET totp_pending_secret_encrypted = $2 WHERE id = $1", [
    userId,
    encryptSecret(secret, secretContext(userId)),
  ]);
  return { secret };
}

/**
 * Finishes enrolment when the code matches the pending secret. Returns the
 * plain backup codes, which are shown once and only their hashes are kept.
 */
export async function confirmEnrollment(
  userId: string,
  code: string,
  now: Date,
  client?: PoolClient,
): Promise<{ recoveryCodes: string[] } | null> {
  const db = client ?? (await getPool().connect());
  try {
    await db.query("BEGIN");
    const result = await db.query<{ pending: string | null }>(
      "SELECT totp_pending_secret_encrypted AS pending FROM auth_users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    const pending = result.rows[0]?.pending;
    const step = pending ? verifyTotp(decryptSecret(pending, secretContext(userId)), code, now) : null;
    if (!pending || step === null) {
      await db.query("ROLLBACK");
      return null;
    }
    const recoveryCodes = generateRecoveryCodes();
    await db.query(
      `UPDATE auth_users SET totp_secret_encrypted = totp_pending_secret_encrypted,
              totp_pending_secret_encrypted = NULL, totp_enabled_at = $2, totp_last_step = $3
        WHERE id = $1`,
      [userId, now, step],
    );
    await db.query("DELETE FROM auth_recovery_codes WHERE user_id = $1", [userId]);
    await db.query(
      "INSERT INTO auth_recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])",
      [userId, recoveryCodes.map((value) => sha256(normalizeRecoveryCode(value)))],
    );
    await db.query("COMMIT");
    return { recoveryCodes };
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    if (!client) (db as PoolClient).release();
  }
}

export async function disableTwoFactor(userId: string, db: Db = getPool()) {
  await db.query(
    `UPDATE auth_users SET totp_secret_encrypted = NULL, totp_pending_secret_encrypted = NULL,
            totp_enabled_at = NULL, totp_last_step = NULL WHERE id = $1`,
    [userId],
  );
  await db.query("DELETE FROM auth_recovery_codes WHERE user_id = $1", [userId]);
}

/**
 * Checks an authenticator code, or failing that a backup code, for a user who
 * has two-step sign-in on. A successful backup code is used up.
 */
export async function verifySecondFactor(
  userId: string,
  code: string,
  now: Date,
  db: Db = getPool(),
): Promise<"totp" | "recovery" | null> {
  const result = await db.query<{ secret: string | null; last_step: string | null }>(
    "SELECT totp_secret_encrypted AS secret, totp_last_step AS last_step FROM auth_users WHERE id = $1",
    [userId],
  );
  const row = result.rows[0];
  if (!row?.secret) return null;

  const lastStep = row.last_step === null ? null : Number(row.last_step);
  const step = verifyTotp(decryptSecret(row.secret, secretContext(userId)), code, now, lastStep);
  if (step !== null) {
    // The condition makes a concurrent second use of the same code lose.
    const updated = await db.query(
      "UPDATE auth_users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)",
      [userId, step],
    );
    return (updated.rowCount ?? 0) > 0 ? "totp" : null;
  }

  const recovery = await db.query(
    "UPDATE auth_recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL",
    [userId, sha256(normalizeRecoveryCode(code))],
  );
  return (recovery.rowCount ?? 0) > 0 ? "recovery" : null;
}

export async function isTwoFactorEnabled(userId: string, db: Db = getPool()) {
  const result = await db.query<{ enabled: boolean }>(
    "SELECT totp_enabled_at IS NOT NULL AS enabled FROM auth_users WHERE id = $1",
    [userId],
  );
  return Boolean(result.rows[0]?.enabled);
}

export async function createSignInChallenge(userId: string, remember: boolean, db: Db = getPool()) {
  const token = randomBytes(32).toString("base64url");
  await db.query("DELETE FROM auth_two_factor_challenges WHERE expires_at < now()");
  await db.query(
    `INSERT INTO auth_two_factor_challenges (token_hash, user_id, remember, expires_at)
     VALUES ($1, $2, $3, now() + ($4 * interval '1 second'))`,
    [sha256(token), userId, remember, CHALLENGE_TTL_SECONDS],
  );
  return { token, maxAgeSeconds: CHALLENGE_TTL_SECONDS };
}

/**
 * Counts an attempt against a sign-in challenge and returns who it belongs to,
 * or null when it is missing, expired or out of attempts.
 */
export async function useSignInChallenge(token: string | undefined, db: Db = getPool()) {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const result = await db.query<{ user_id: string; remember: boolean }>(
    `UPDATE auth_two_factor_challenges SET attempts = attempts + 1
      WHERE token_hash = $1 AND expires_at > now() AND attempts < $2
      RETURNING user_id, remember`,
    [sha256(token), MAX_CHALLENGE_ATTEMPTS],
  );
  const row = result.rows[0];
  return row ? { userId: row.user_id, remember: row.remember } : null;
}

export async function finishSignInChallenge(token: string, db: Db = getPool()) {
  await db.query("DELETE FROM auth_two_factor_challenges WHERE token_hash = $1", [sha256(token)]);
}
