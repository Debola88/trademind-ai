// Staff access: who works on CorraTrade and which admin tabs each can use.
// Only the superadmin calls these (checked by the route).

import type { PoolClient } from "pg";
import { normalizeGrant, STAFF_PRESETS } from "@trademind/shared/permissions";
import { getPool } from "../market-data-store";
import { AdminError, writePermissions } from "./users";

type Db = Pick<PoolClient, "query">;

export async function listStaff(db: Db = getPool()) {
  const result = await db.query<{ id: string; email: string; username: string | null; role: string; last_seen_at: Date | null; two_factor: boolean; permissions: string[] | null }>(
    `SELECT u.id, u.email, u.username, u.role, u.last_seen_at, u.totp_enabled_at IS NOT NULL AS two_factor,
            (SELECT array_agg(permission ORDER BY permission) FROM staff_permissions AS sp WHERE sp.user_id = u.id) AS permissions
       FROM auth_users AS u WHERE u.role IN ('staff', 'superadmin') ORDER BY (u.role = 'superadmin') DESC, u.email`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    lastSeenAt: row.last_seen_at?.toISOString() ?? null,
    twoFactor: row.two_factor,
    permissions: row.permissions ?? [],
  }));
}

async function target(db: Db, who: { id?: unknown; email?: unknown }) {
  const byId = typeof who.id === "string" && /^[0-9a-f-]{36}$/i.test(who.id);
  const byEmail = typeof who.email === "string" && who.email.includes("@");
  if (!byId && !byEmail) throw new AdminError("Say who: an account id or email.");
  const result = await db.query<{ id: string; email: string; role: string }>(
    byId ? "SELECT id, email, role FROM auth_users WHERE id = $1" : "SELECT id, email, role FROM auth_users WHERE email = lower($1)",
    [byId ? who.id : (who.email as string).trim()],
  );
  const row = result.rows[0];
  if (!row) throw new AdminError("No account found. Create the account first (Users → Create account).", 404);
  if (row.role === "superadmin") throw new AdminError("The owner's access cannot be changed here.", 409);
  return row;
}

/**
 * Makes someone staff with exactly these permissions (replacing any they had).
 * Unknown and owner-only permissions are refused; actions bring in their tab.
 */
export async function setStaffAccess(who: { id?: unknown; email?: unknown }, requested: unknown, grantedBy: string, db: Db = getPool()) {
  const grant = normalizeGrant(requested);
  if (!grant.ok) throw new AdminError(grant.error);
  if (grant.permissions.length === 0) throw new AdminError("Tick at least one tab, or use Remove access instead.");
  const person = await target(db, who);
  const before = (await db.query<{ permission: string }>("SELECT permission FROM staff_permissions WHERE user_id = $1 ORDER BY permission", [person.id])).rows.map((row) => row.permission);
  await db.query("UPDATE auth_users SET role = 'staff' WHERE id = $1", [person.id]);
  await writePermissions(person.id, grant.permissions, grantedBy, db);
  return { id: person.id, email: person.email, before: { role: person.role, permissions: before }, after: { role: "staff", permissions: grant.permissions } };
}

/** Takes all staff access away; the person keeps a normal account. */
export async function removeStaffAccess(who: { id?: unknown; email?: unknown }, db: Db = getPool()) {
  const person = await target(db, who);
  const before = (await db.query<{ permission: string }>("SELECT permission FROM staff_permissions WHERE user_id = $1 ORDER BY permission", [person.id])).rows.map((row) => row.permission);
  await db.query("DELETE FROM staff_permissions WHERE user_id = $1", [person.id]);
  await db.query("UPDATE auth_users SET role = 'user' WHERE id = $1", [person.id]);
  return { id: person.id, email: person.email, before: { role: person.role, permissions: before }, after: { role: "user", permissions: [] } };
}

export type StaffPreset = { id: string; label: string; permissions: string[] };

const PRESETS_KEY = "staff_presets";

/** Checks a list of presets: up to 12, each a short unique name and a valid, non-empty grant. */
export function checkPresets(input: unknown): StaffPreset[] {
  if (!Array.isArray(input)) throw new AdminError("Send a list of presets.");
  if (input.length > 12) throw new AdminError("Keep it to 12 presets or fewer.");
  const seen = new Set<string>();
  return input.map((raw) => {
    const item = (raw ?? {}) as { label?: unknown; permissions?: unknown };
    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (!label || label.length > 30) throw new AdminError("Each preset needs a name of up to 30 characters.");
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "preset";
    if (seen.has(id)) throw new AdminError(`Two presets are called "${label}".`);
    seen.add(id);
    const grant = normalizeGrant(item.permissions);
    if (!grant.ok) throw new AdminError(`${label}: ${grant.error}`);
    if (grant.permissions.length === 0) throw new AdminError(`${label}: tick at least one box.`);
    return { id, label, permissions: grant.permissions };
  });
}

/** The presets offered when giving access: the owner's own list, or the built-in ones. */
export async function getStaffPresets(db: Db = getPool()): Promise<{ presets: StaffPreset[]; custom: boolean }> {
  const result = await db.query<{ value: unknown }>("SELECT value FROM platform_settings WHERE key = $1", [PRESETS_KEY]).catch(() => ({ rows: [] as Array<{ value: unknown }> }));
  if (result.rows[0]) {
    try {
      return { presets: checkPresets(result.rows[0].value), custom: true };
    } catch {
      // A stored list that no longer validates (a permission was renamed) falls back to the defaults.
    }
  }
  return { presets: STAFF_PRESETS.map((preset) => ({ id: preset.id, label: preset.label, permissions: [...preset.permissions] })), custom: false };
}

/** Replaces the owner's presets; null goes back to the built-in ones. */
export async function saveStaffPresets(input: unknown, by: string, db: Db = getPool()) {
  const before = await getStaffPresets(db);
  if (input === null) {
    await db.query("DELETE FROM platform_settings WHERE key = $1", [PRESETS_KEY]);
  } else {
    const presets = checkPresets(input);
    await db.query(
      `INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [PRESETS_KEY, JSON.stringify(presets.map(({ label, permissions }) => ({ label, permissions }))), by],
    );
  }
  return { before: before.presets, after: (await getStaffPresets(db)).presets };
}
