// Admin console: the users table, one user's full picture, and the changes
// staff can make to an account. Access is checked by the caller (adminRoute);
// these functions trust that and only enforce data rules.

import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { hashPassword } from "../auth-password.mjs";
import { ENTITLED_SQL } from "../billing/entitlement";
import { checkUsername, setProfile } from "../community/store";
import { getPool } from "../market-data-store";
import { normalizeEmail } from "../account-store";

type Db = Pick<PoolClient, "query">;

export class AdminError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "AdminError";
  }
}

/** A date far enough ahead to mean "no end date" for free Pro. */
export const NO_END_DATE = "9999-12-31T00:00:00.000Z";
const NIL_USER = "00000000-0000-0000-0000-000000000000";

async function billingTablesExist(db: Db) {
  const result = await db.query<{ name: string | null }>("SELECT to_regclass('public.billing_subscriptions')::text AS name");
  return Boolean(result.rows[0]?.name);
}

/** How the account's plan comes about, best first: paid, Pro by hand, free Pro until a date, trial, Free. */
const planKindSql = (billing: boolean) => `CASE
  ${billing ? `WHEN EXISTS (SELECT 1 FROM billing_subscriptions AS s WHERE s.user_id = u.id AND ${ENTITLED_SQL}) THEN 'paid'` : ""}
  WHEN u.plan = 'pro' THEN 'pro'
  WHEN u.comp_pro_until > now() THEN 'comp'
  WHEN u.trial_ends_at > now() THEN 'trial'
  ELSE 'free' END`;

const statusSql = `CASE
  WHEN u.email_verified_at IS NULL THEN 'unconfirmed'
  WHEN NOT u.is_active THEN 'disabled'
  WHEN u.community_banned_until > now() THEN 'muted'
  ELSE 'active' END`;

const userColumnsSql = (billing: boolean) => `
  u.id, u.email, u.username, u.display_name, u.role, u.country, u.created_at, u.last_seen_at,
  u.trial_ends_at, u.comp_pro_until, u.community_banned_until, u.terms_version, u.consented_at,
  ${planKindSql(billing)} AS plan_kind,
  ${statusSql} AS status,
  (SELECT COUNT(*) FROM tester_strategies AS s WHERE s.user_id = u.id)::int AS strategies,
  (SELECT COUNT(*) FROM tester_runs AS r WHERE r.user_id = u.id AND r.created_at >= date_trunc('month', now()))::int AS tests_month,
  (SELECT COUNT(*) FROM strategy_deployments AS d WHERE d.user_id = u.id AND d.status = 'active')::int AS running,
  (SELECT string_agg(DISTINCT bc.environment, ',') FROM broker_connections AS bc WHERE bc.user_id = u.id AND bc.status <> 'disconnected') AS brokers,
  (SELECT COUNT(*) FROM user_activity_days AS a WHERE a.user_id = u.id AND a.day > (now() AT TIME ZONE 'UTC')::date - 30)::int AS active_days_30`;

type UserRow = {
  id: string; email: string; username: string | null; display_name: string | null; role: string; country: string | null;
  created_at: Date; last_seen_at: Date | null; trial_ends_at: Date | null; comp_pro_until: Date | null; community_banned_until: Date | null;
  terms_version: string | null; consented_at: Date | null; plan_kind: string; status: string;
  strategies: number; tests_month: number; running: number; brokers: string | null; active_days_30: number;
};

const iso = (value: Date | null) => (value ? value.toISOString() : null);

export type AdminUserRow = ReturnType<typeof toUser>;
function toUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    country: row.country,
    joinedAt: row.created_at.toISOString(),
    lastSeenAt: iso(row.last_seen_at),
    planKind: row.plan_kind as "paid" | "pro" | "comp" | "trial" | "free",
    compProUntil: iso(row.comp_pro_until),
    trialEndsAt: iso(row.trial_ends_at),
    mutedUntil: iso(row.community_banned_until),
    status: row.status as "active" | "unconfirmed" | "disabled" | "muted",
    termsAcceptedAt: iso(row.consented_at),
    strategies: row.strategies,
    testsThisMonth: row.tests_month,
    running: row.running,
    brokers: row.brokers ? row.brokers.split(",") : [],
    activeDays30: row.active_days_30,
  };
}

/** Sortable columns. Only these keys reach the SQL, never raw input. */
const USER_SORTS: Record<string, string> = {
  email: "email",
  username: "username",
  joined: "created_at",
  last_seen: "last_seen_at",
  plan: "plan_kind",
  status: "status",
  country: "country",
  strategies: "strategies",
  tests: "tests_month",
  running: "running",
  active_days: "active_days_30",
};

export type UserListQuery = { q?: string | null; sort?: string | null; dir?: string | null; plan?: string | null; status?: string | null; role?: string | null; page?: number };
export const PAGE_SIZE = 50;

/** The users table: filtered, sorted and paged in the database. */
export async function listUsers(query: UserListQuery, db: Db = getPool()) {
  const billing = await billingTablesExist(db);
  const sortColumn = USER_SORTS[query.sort ?? ""] ?? "created_at";
  const direction = query.dir === "asc" ? "ASC" : "DESC";
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const search = query.q?.trim() ? `%${query.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const plan = ["paid", "pro", "comp", "trial", "free"].includes(query.plan ?? "") ? query.plan : null;
  const status = ["active", "unconfirmed", "disabled", "muted"].includes(query.status ?? "") ? query.status : null;
  const role = ["user", "staff", "superadmin"].includes(query.role ?? "") ? query.role : null;
  const result = await db.query<UserRow & { total: string }>(
    `SELECT *, COUNT(*) OVER () AS total FROM (
       SELECT ${userColumnsSql(billing)} FROM auth_users AS u
        WHERE ($1::text IS NULL OR u.email ILIKE $1 OR u.username ILIKE $1 OR u.display_name ILIKE $1)
     ) AS x
     WHERE ($2::text IS NULL OR plan_kind = $2) AND ($3::text IS NULL OR status = $3) AND ($4::text IS NULL OR role = $4)
     ORDER BY ${sortColumn} ${direction} NULLS LAST, id
     LIMIT ${PAGE_SIZE} OFFSET $5`,
    [search, plan, status, role, (page - 1) * PAGE_SIZE],
  );
  return { users: result.rows.map(toUser), total: Number(result.rows[0]?.total ?? 0), page, pageSize: PAGE_SIZE };
}

/** One user's full picture for the admin user page. Never includes secrets. */
export async function getUserDetail(id: string, db: Db = getPool()) {
  const billing = await billingTablesExist(db);
  const found = await db.query<UserRow>(`SELECT ${userColumnsSql(billing)} FROM auth_users AS u WHERE u.id = $1`, [id]);
  if (!found.rows[0]) return null;
  const [deployments, paperTrades, brokerOrders, connections, notes, actions, permissions, subscriptions] = await Promise.all([
    db.query(
      `SELECT id, name, mode, status, instruments, paused_reason, created_at, last_run_at FROM strategy_deployments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [id],
    ),
    db.query(
      `SELECT p.id, p.symbol, p.side, p.status, p.entry_price::float AS entry, p.close_price::float AS close, p.pnl_usd::float AS pnl,
              p.risk_usd::float AS risk, p.exit_reason, p.opened_at, p.closed_at, d.name AS strategy
         FROM paper_trades AS p JOIN strategy_deployments AS d ON d.id = p.deployment_id
        WHERE d.user_id = $1 ORDER BY p.opened_at DESC LIMIT 50`,
      [id],
    ),
    db.query(
      `SELECT i.id, i.symbol, i.direction, i.state, i.planned_entry::float AS planned, i.fill_price::float AS fill, i.realized_pnl::float AS pnl,
              i.risk_amount::float AS risk, i.account_currency AS currency, i.exit_reason, i.error, i.created_at, i.closed_at, bc.environment
         FROM order_intents AS i LEFT JOIN broker_connections AS bc ON bc.id = i.connection_id
        WHERE i.user_id = $1 ORDER BY i.created_at DESC LIMIT 50`,
      [id],
    ),
    db.query(
      `SELECT id, broker, environment, label, account_currency, status, last_error, last_verified_at, created_at
         FROM broker_connections WHERE user_id = $1 AND status <> 'disconnected' ORDER BY created_at`,
      [id],
    ),
    db.query(`SELECT id, author_email, body, created_at FROM admin_notes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [id]),
    db.query(
      `SELECT id, admin_email, action, detail, created_at FROM admin_audit_log WHERE target = $1 ORDER BY created_at DESC LIMIT 100`,
      [id],
    ),
    db.query<{ permission: string }>(`SELECT permission FROM staff_permissions WHERE user_id = $1 ORDER BY permission`, [id]),
    billing
      ? db.query(
          `SELECT provider, status, current_period_end, cancel_at_period_end, created_at FROM billing_subscriptions WHERE user_id = $1 ORDER BY created_at DESC`,
          [id],
        )
      : Promise.resolve({ rows: [] }),
  ]);
  return {
    user: toUser(found.rows[0]),
    permissions: permissions.rows.map((row) => row.permission),
    deployments: deployments.rows,
    paperTrades: paperTrades.rows,
    brokerOrders: brokerOrders.rows,
    connections: connections.rows,
    notes: notes.rows,
    actions: actions.rows,
    subscriptions: subscriptions.rows,
  };
}

/** The row a change is about, for before/after in the audit log. */
async function accountSnapshot(db: Db, id: string) {
  const result = await db.query<{ id: string; email: string; role: string; plan: string; is_active: boolean; username: string | null; comp_pro_until: Date | null; trial_ends_at: Date | null }>(
    "SELECT id, email, role, plan, is_active, username, comp_pro_until, trial_ends_at FROM auth_users WHERE id = $1",
    [id],
  );
  const row = result.rows[0];
  if (!row) throw new AdminError("That account was not found.", 404);
  return row;
}

const snapshot = (row: Awaited<ReturnType<typeof accountSnapshot>>) => ({
  role: row.role,
  plan: row.plan,
  active: row.is_active,
  username: row.username,
  compProUntil: iso(row.comp_pro_until),
  trialEndsAt: iso(row.trial_ends_at),
});

/** A future date given by staff (ISO), or "none" for no end date; null when invalid. */
export function parseUntil(value: unknown, nowMs = Date.now()): string | null {
  if (value === "none") return NO_END_DATE;
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms <= nowMs || ms > nowMs + 5 * 366 * 86_400_000) return null;
  return new Date(ms).toISOString();
}

/** Plan changes. Returns the before/after for the audit log. */
export async function changePlan(
  id: string,
  change: { kind: "free" } | { kind: "pro" } | { kind: "comp"; until: string } | { kind: "trial"; until: string | null },
  db: Db = getPool(),
) {
  const before = await accountSnapshot(db, id);
  if (change.kind === "free") {
    // Ends Pro given by hand and free Pro; a trial or paid subscription is separate.
    await db.query("UPDATE auth_users SET plan = 'free', comp_pro_until = NULL WHERE id = $1", [id]);
  } else if (change.kind === "pro") {
    await db.query("UPDATE auth_users SET plan = 'pro', comp_pro_until = NULL WHERE id = $1", [id]);
  } else if (change.kind === "comp") {
    await db.query("UPDATE auth_users SET comp_pro_until = $2, comp_reminder_sent_at = NULL WHERE id = $1", [id, change.until]);
  } else {
    await db.query("UPDATE auth_users SET trial_ends_at = $2 WHERE id = $1", [id, change.until]);
  }
  return { before: snapshot(before), after: snapshot(await accountSnapshot(db, id)) };
}

/** Sets or changes someone's username, with the same rules as the community. */
export async function setUsernameFor(id: string, username: unknown, db: Db = getPool()) {
  const before = await accountSnapshot(db, id);
  const check = await checkUsername(id, username, db);
  if (!check.available) throw new AdminError(check.problem ?? "That username cannot be used.", 409);
  await setProfile(id, { username: check.username }, db, { byStaff: true });
  return { before: { username: before.username }, after: { username: check.username } };
}

/**
 * Corrects an account's email address (for example a typo when the account was
 * opened). Owner accounts are never changed here, and only the owner may change
 * a staff account's address. The account stays confirmed (staff vouch for the
 * new address, as when opening an account), and links already sent to the old
 * address stop working.
 */
export async function changeEmailFor(id: string, rawEmail: unknown, actor: { id: string; role: string }, db: Db = getPool()) {
  const before = await accountSnapshot(db, id);
  if (before.role === "superadmin") throw new AdminError("An owner account's email cannot be changed here.", 409);
  if (before.role === "staff" && actor.role !== "superadmin") throw new AdminError("Only the owner can change a staff member's email.", 403);
  const email = normalizeEmail(rawEmail);
  if (!email) throw new AdminError("Enter a valid email address.");
  if (email === before.email) throw new AdminError("That is already their email address.", 409);
  const taken = await db.query("SELECT 1 FROM auth_users WHERE email = $1 AND id <> $2", [email, id]);
  if ((taken.rowCount ?? 0) > 0) throw new AdminError("Another account already uses that email address.", 409);
  try {
    await db.query("UPDATE auth_users SET email = $2 WHERE id = $1", [id, email]);
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new AdminError("Another account already uses that email address.", 409);
    throw error;
  }
  // Links sent to the old address (invitation, reset, confirmation) may have gone to the wrong person.
  const cancelled = await db.query("UPDATE auth_email_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [id]);
  return { before: { email: before.email }, after: { email }, cancelledLinks: cancelled.rowCount ?? 0 };
}

/** Disables or re-enables an account. The owner's own account can never be disabled here. */
export async function setDisabled(id: string, disabled: boolean, actorId: string, db: Db = getPool()) {
  const before = await accountSnapshot(db, id);
  if (id === actorId) throw new AdminError("You cannot disable your own account.", 409);
  if (before.role === "superadmin") throw new AdminError("The owner's account cannot be disabled.", 409);
  await db.query("UPDATE auth_users SET is_active = $2 WHERE id = $1", [id, !disabled]);
  if (disabled) await db.query("DELETE FROM auth_sessions WHERE user_id = $1", [id]);
  return { before: { active: before.is_active }, after: { active: !disabled } };
}

/** Ends every session of the account (they must sign in again). */
export async function signOutEverywhere(id: string, db: Db = getPool()) {
  await accountSnapshot(db, id);
  const result = await db.query("DELETE FROM auth_sessions WHERE user_id = $1", [id]);
  return { sessionsEnded: result.rowCount ?? 0 };
}

export async function addNote(id: string, author: { id: string; email: string }, body: unknown, db: Db = getPool()) {
  await accountSnapshot(db, id);
  const text = typeof body === "string" ? body.trim() : "";
  if (!text || text.length > 2000) throw new AdminError("Write a note of up to 2000 characters.");
  await db.query("INSERT INTO admin_notes (user_id, author_id, author_email, body) VALUES ($1, $2, $3, $4)", [id, author.id, author.email, text]);
}

export type CreateAccountInput = {
  email: unknown;
  username: unknown;
  displayName?: unknown;
  country?: unknown;
  plan?: { kind: "free" } | { kind: "pro" } | { kind: "comp"; until: string };
  /** Superadmin only: make the person staff with these permissions (already normalised). */
  staffPermissions?: string[] | null;
};

/**
 * Opens an account for someone: confirmed email, the username already set,
 * an unusable password (they choose one from the emailed link), and the plan.
 * They accept the Terms at first sign-in.
 */
export async function createAccountForSomeone(input: CreateAccountInput, grantedBy: string, db: Db = getPool()) {
  const email = normalizeEmail(input.email);
  if (!email) throw new AdminError("Enter a valid email address.");
  const exists = await db.query("SELECT 1 FROM auth_users WHERE email = $1", [email]);
  if ((exists.rowCount ?? 0) > 0) throw new AdminError("An account with that email already exists.", 409);
  const check = await checkUsername(NIL_USER, input.username, db);
  if (!check.available) throw new AdminError(check.problem ?? "That username cannot be used.", 409);
  const displayName = typeof input.displayName === "string" && input.displayName.trim() ? input.displayName.trim().slice(0, 40) : null;
  const country = typeof input.country === "string" && /^[A-Za-z]{2}$/.test(input.country.trim()) ? input.country.trim().toUpperCase() : null;
  const plan = input.plan ?? { kind: "free" as const };
  // Nobody knows this password; the person replaces it from the emailed link.
  const unusableHash = await hashPassword(randomBytes(48).toString("base64url"));
  const role = input.staffPermissions ? "staff" : "user";
  let created;
  try {
    created = await db.query<{ id: string }>(
      `INSERT INTO auth_users (email, password_hash, email_verified_at, username, display_name, country, plan, comp_pro_until, role)
       VALUES ($1, $2, now(), $3, $4, $5, $6, $7, $8) RETURNING id`,
      [email, unusableHash, check.username, displayName, country, plan.kind === "pro" ? "pro" : "free", plan.kind === "comp" ? plan.until : null, role],
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new AdminError("That email or username was just taken. Try again.", 409);
    throw error;
  }
  const id = created.rows[0].id;
  if (input.staffPermissions?.length) await writePermissions(id, input.staffPermissions, grantedBy, db);
  return { id, email, username: check.username, plan, role };
}

/** Replaces a staff member's permissions with `permissions` (already normalised). */
export async function writePermissions(userId: string, permissions: string[], grantedBy: string, db: Db = getPool()) {
  await db.query("DELETE FROM staff_permissions WHERE user_id = $1 AND NOT (permission = ANY($2::text[]))", [userId, permissions]);
  if (permissions.length) {
    await db.query(
      `INSERT INTO staff_permissions (user_id, permission, granted_by)
       SELECT $1, permission, $3 FROM unnest($2::text[]) AS permission
       ON CONFLICT (user_id, permission) DO NOTHING`,
      [userId, permissions, grantedBy],
    );
  }
}

/** Plain words for a plan, for emails and the audit log. */
export function planLine(plan: CreateAccountInput["plan"]) {
  if (!plan || plan.kind === "free") return "You start on the Free plan.";
  if (plan.kind === "pro") return "You have the Pro plan.";
  if (plan.until === NO_END_DATE) return "You have Pro, free, with no end date.";
  return `You have Pro, free until ${new Date(plan.until).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.`;
}
