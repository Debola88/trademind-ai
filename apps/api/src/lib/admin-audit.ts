import type { PoolClient } from "pg";
import { getPool } from "./market-data-store";
import { networkLabel } from "./signup-guard";

// A record of every action taken with admin rights: who, what, on what, when,
// and from which network (hashed). Entries are never edited or deleted here.

type Db = Pick<PoolClient, "query">;

export type AuditEntry = {
  id: string;
  adminEmail: string;
  action: string;
  target: string | null;
  detail: unknown;
  createdAt: string;
};

export async function recordAdminAction(
  admin: { id: string; email: string },
  entry: { action: string; target?: string | null; detail?: unknown; ip?: string },
  db: Db = getPool(),
) {
  await db.query(
    "INSERT INTO admin_audit_log (admin_id, admin_email, action, target, detail, network_hash) VALUES ($1, $2, $3, $4, $5::jsonb, $6)",
    [admin.id, admin.email, entry.action, entry.target ?? null, entry.detail === undefined ? null : JSON.stringify(entry.detail), entry.ip ? networkLabel(entry.ip) : null],
  );
}

export async function listAdminActions(limit = 200, db: Db = getPool()): Promise<AuditEntry[]> {
  const result = await db.query<{ id: string; admin_email: string; action: string; target: string | null; detail: unknown; created_at: Date }>(
    "SELECT id, admin_email, action, target, detail, created_at FROM admin_audit_log ORDER BY created_at DESC LIMIT $1",
    [Math.min(Math.max(limit, 1), 500)],
  );
  return result.rows.map((row) => ({ id: row.id, adminEmail: row.admin_email, action: row.action, target: row.target, detail: row.detail, createdAt: row.created_at.toISOString() }));
}
