// Broker connections: stored encrypted, decrypted only at the moment an
// adapter call needs them, never returned to the browser.

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { decryptSecret, encryptSecret } from "../crypto";
import { getPool } from "../market-data-store";
import { getBroker } from "./registry";
import type { BrokerAdapter, BrokerId, Connection, Environment } from "./types";

type Db = Pick<PoolClient, "query">;

export type ConnectionView = {
  id: string;
  broker: BrokerId;
  environment: Environment;
  label: string;
  accountId: string;
  accountCurrency: string;
  symbolMap: Record<string, string>;
  status: "active" | "error" | "disconnected";
  lastVerifiedAt: string | null;
  lastError: string | null;
  createdAt: string;
};

type Row = {
  id: string;
  user_id: string;
  broker: BrokerId;
  environment: Environment;
  label: string;
  account_id: string;
  account_currency: string;
  encrypted_credentials: string;
  symbol_map: Record<string, string>;
  status: ConnectionView["status"];
  last_verified_at: Date | null;
  last_error: string | null;
  consecutive_failures: number;
  created_at: Date;
};

const context = (id: string) => `broker:${id}`;

const toView = (row: Row): ConnectionView => ({
  id: row.id,
  broker: row.broker,
  environment: row.environment,
  label: row.label,
  accountId: row.account_id,
  accountCurrency: row.account_currency,
  symbolMap: row.symbol_map,
  status: row.status,
  lastVerifiedAt: row.last_verified_at?.toISOString() ?? null,
  lastError: row.last_error,
  createdAt: row.created_at.toISOString(),
});

export async function listConnections(userId: string, db: Db = getPool()) {
  const result = await db.query<Row>(
    "SELECT * FROM broker_connections WHERE user_id = $1 AND status <> 'disconnected' ORDER BY created_at",
    [userId],
  );
  return result.rows.map(toView);
}

export async function saveConnection(
  input: {
    userId: string;
    broker: BrokerId;
    environment: Environment;
    accountId: string;
    label: string;
    currency: string;
    credentials: Record<string, string>;
    symbolMap: Record<string, string>;
  },
  db: Db = getPool(),
) {
  // The id is chosen first because it is part of the encryption context.
  const id = randomUUID();
  const sealed = encryptSecret(JSON.stringify(input.credentials), context(id));
  const result = await db.query<Row>(
    `INSERT INTO broker_connections
       (id, user_id, broker, environment, label, account_id, account_currency, encrypted_credentials, symbol_map, last_verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, now())
     ON CONFLICT (user_id, broker, environment, account_id) DO UPDATE SET
       label = EXCLUDED.label, account_currency = EXCLUDED.account_currency,
       -- Re-connecting keeps the existing id, so re-seal under that id.
       encrypted_credentials = broker_connections.encrypted_credentials,
       symbol_map = EXCLUDED.symbol_map, status = 'active', last_error = NULL,
       consecutive_failures = 0, last_verified_at = now(), updated_at = now()
     RETURNING *`,
    [id, input.userId, input.broker, input.environment, input.label.slice(0, 80), input.accountId, input.currency, sealed, JSON.stringify(input.symbolMap)],
  );
  const row = result.rows[0];
  if (row.id !== id) {
    // An existing connection was refreshed: store the new credentials under its own id.
    await db.query("UPDATE broker_connections SET encrypted_credentials = $2 WHERE id = $1", [
      row.id,
      encryptSecret(JSON.stringify(input.credentials), context(row.id)),
    ]);
  }
  return toView(row);
}

export async function updateSymbolMap(userId: string, id: string, symbolMap: Record<string, string>, db: Db = getPool()) {
  const result = await db.query<Row>(
    "UPDATE broker_connections SET symbol_map = $3::jsonb, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING *",
    [id, userId, JSON.stringify(symbolMap)],
  );
  return result.rows[0] ? toView(result.rows[0]) : null;
}

/** Disconnects: credentials are erased and strategies using the connection are paused. */
export async function disconnect(userId: string, id: string, db: Db = getPool()) {
  const result = await db.query(
    `UPDATE broker_connections SET status = 'disconnected', encrypted_credentials = '', updated_at = now()
      WHERE id = $1 AND user_id = $2 AND status <> 'disconnected'`,
    [id, userId],
  );
  if ((result.rowCount ?? 0) === 0) return false;
  await db.query(
    `UPDATE strategy_deployments SET status = 'paused', paused_reason = 'The broker connection was removed.', updated_at = now()
      WHERE broker_connection_id = $1 AND status = 'active'`,
    [id],
  );
  return true;
}

export type LiveConnection = { view: ConnectionView; userId: string; adapter: BrokerAdapter; connection: Connection; consecutiveFailures: number };

/** A connection ready for adapter calls, with credentials decrypted in memory only. */
export async function openConnection(id: string, db: Db = getPool(), fetchImpl: typeof fetch = fetch): Promise<LiveConnection | null> {
  const result = await db.query<Row>("SELECT * FROM broker_connections WHERE id = $1", [id]);
  const row = result.rows[0];
  if (!row || row.status === "disconnected" || !row.encrypted_credentials) return null;
  const adapter = getBroker(row.broker);
  if (!adapter) return null;
  const credentials = JSON.parse(decryptSecret(row.encrypted_credentials, context(row.id))) as Record<string, string>;
  return {
    view: toView(row),
    userId: row.user_id,
    adapter,
    connection: {
      environment: row.environment,
      accountId: row.account_id,
      credentials,
      fetch: fetchImpl,
      onCredentialsChanged: (renewed) => saveRenewedCredentials(row.id, renewed),
    },
    consecutiveFailures: row.consecutive_failures,
  };
}

/**
 * Stores credentials an adapter renewed (a refreshed token). It uses the pool,
 * not the caller's transaction: a renewed token must be kept even if the order
 * work around it fails and rolls back, or the old, spent token would be reused.
 * A disconnected connection is left alone.
 */
export async function saveRenewedCredentials(id: string, credentials: Record<string, string>, db: Db = getPool()) {
  await db.query(
    `UPDATE broker_connections SET encrypted_credentials = $2, updated_at = now()
      WHERE id = $1 AND status <> 'disconnected'`,
    [id, encryptSecret(JSON.stringify(credentials), context(id))],
  );
}

export async function recordConnectionSuccess(id: string, db: Db = getPool()) {
  await db.query("UPDATE broker_connections SET consecutive_failures = 0, status = 'active', last_error = NULL, last_verified_at = now() WHERE id = $1", [id]);
}

/** Counts a failure; returns the new count. Authentication failures also mark the connection broken. */
export async function recordConnectionFailure(id: string, message: string, authFailure: boolean, db: Db = getPool()) {
  const result = await db.query<{ consecutive_failures: number }>(
    `UPDATE broker_connections
        SET consecutive_failures = consecutive_failures + 1, last_error = $2,
            status = CASE WHEN $3 THEN 'error' ELSE status END, updated_at = now()
      WHERE id = $1 RETURNING consecutive_failures`,
    [id, message.slice(0, 500), authFailure],
  );
  return result.rows[0]?.consecutive_failures ?? 0;
}
