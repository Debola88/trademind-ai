import { createHmac } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";

// Keeps account creation honest:
//  - one account per device: a device is known by a long-lived cookie, and by a
//    browser fingerprint when it is seen from the same network (fingerprints
//    alone are shared by identical phones, so they never block on their own);
//  - at most SIGNUPS_PER_NETWORK_PER_DAY new accounts per internet connection;
//  - one free trial per device, even after the account is deleted.
// A device is freed when its account is deleted. Accounts that were never
// confirmed stop holding a device after a day. Suspended accounts keep theirs,
// so a ban cannot be dodged by signing up again.
//
// Identifiers are stored as keyed hashes only.

type Db = Pick<PoolClient, "query">;

export const SIGNUPS_PER_NETWORK_PER_DAY = 3;
export const TRIAL_DAYS = 7;

export type DeviceSignals = { deviceId: string; fingerprint: string | null; ip: string };
type Hashed = { cookie: string; fingerprint: string | null; network: string };

export type SignupCheck =
  | { allowed: true; trialEligible: boolean }
  | { allowed: false; reason: "device" | "network" };

function secret() {
  return process.env.SIGNUP_GUARD_SECRET || process.env.APP_ENCRYPTION_KEY || "corratrade-signup-guard";
}

export function hashIdentifier(kind: string, value: string) {
  return createHmac("sha256", secret()).update(`${kind}\0${value}`).digest("hex");
}

/** The internet connection an address belongs to: the IPv4 address, or an IPv6 /64 (one household or phone). */
export function networkOf(ip: string) {
  const address = ip.trim().toLowerCase().replace(/^::ffff:/, "");
  if (!address.includes(":")) return address;
  const [head] = address.split("::");
  const groups = address.includes("::") ? head.split(":").filter(Boolean) : address.split(":");
  return `${groups.slice(0, 4).join(":")}::/64`;
}

export const isFingerprint = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function hashed(signals: DeviceSignals): Hashed {
  return {
    cookie: hashIdentifier("cookie", signals.deviceId),
    fingerprint: signals.fingerprint ? hashIdentifier("fingerprint", signals.fingerprint) : null,
    network: hashIdentifier("network", networkOf(signals.ip)),
  };
}

// An account holds its devices while it exists, unless it was never confirmed
// and is more than a day old.
const HOLDS_DEVICE = `(users.email_verified_at IS NOT NULL OR users.created_at > now() - interval '1 day')`;

export async function checkSignup(signals: DeviceSignals, db: Db = getPool()): Promise<SignupCheck> {
  const ids = hashed(signals);
  const device = await db.query(
    `SELECT 1 FROM account_devices AS d JOIN auth_users AS users ON users.id = d.user_id
      WHERE ${HOLDS_DEVICE}
        AND ((d.kind = 'cookie' AND d.device_hash = $1)
          OR (d.kind = 'fingerprint' AND d.device_hash = $2 AND d.network_hash = $3))
      LIMIT 1`,
    [ids.cookie, ids.fingerprint, ids.network],
  );
  if ((device.rowCount ?? 0) > 0) return { allowed: false, reason: "device" };

  const recent = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM signup_networks WHERE network_hash = $1 AND created_at > now() - interval '1 day'",
    [ids.network],
  );
  if (Number(recent.rows[0]?.count ?? 0) >= SIGNUPS_PER_NETWORK_PER_DAY) return { allowed: false, reason: "network" };

  const claimed = await db.query(
    "SELECT 1 FROM trial_claims WHERE (kind = 'cookie' AND device_hash = $1) OR (kind = 'fingerprint' AND device_hash = $2) LIMIT 1",
    [ids.cookie, ids.fingerprint],
  );
  return { allowed: true, trialEligible: (claimed.rowCount ?? 0) === 0 };
}

async function bindDevice(db: Db, userId: string, ids: Hashed) {
  const rows: Array<[string, string]> = [["cookie", ids.cookie]];
  if (ids.fingerprint) rows.push(["fingerprint", ids.fingerprint]);
  for (const [kind, hash] of rows) {
    await db.query(
      `INSERT INTO account_devices (kind, device_hash, network_hash, user_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT (kind, device_hash, user_id) DO UPDATE SET network_hash = EXCLUDED.network_hash`,
      [kind, hash, ids.network, userId],
    );
  }
}

/** Records a new account's device and network, and claims the trial for the device when it is eligible. */
export async function recordSignup(userId: string, signals: DeviceSignals, trialEligible: boolean, db: Db = getPool()) {
  const ids = hashed(signals);
  await bindDevice(db, userId, ids);
  await db.query("DELETE FROM signup_networks WHERE created_at < now() - interval '2 days'");
  await db.query("INSERT INTO signup_networks (network_hash) VALUES ($1)", [ids.network]);
  if (trialEligible) {
    await db.query("UPDATE auth_users SET trial_eligible = true WHERE id = $1", [userId]);
    await db.query("INSERT INTO trial_claims (kind, device_hash) VALUES ('cookie', $1) ON CONFLICT DO NOTHING", [ids.cookie]);
    if (ids.fingerprint) await db.query("INSERT INTO trial_claims (kind, device_hash) VALUES ('fingerprint', $1) ON CONFLICT DO NOTHING", [ids.fingerprint]);
  }
}

/** Ties the device someone signs in on to their account, so it cannot be used to open another. */
export async function recordSignInDevice(userId: string, signals: Omit<DeviceSignals, "fingerprint">, db: Db = getPool()) {
  await bindDevice(db, userId, hashed({ ...signals, fingerprint: null }));
}

/** A one-way label for an address, for logs that should not hold it in the clear. */
export const networkLabel = (ip: string) => hashIdentifier("network", networkOf(ip));
