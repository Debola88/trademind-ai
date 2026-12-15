/**
 * The sealed track record. A job turns what a deployment did (its start, signals,
 * trades, orders, pauses) into hash-chained entries, so the history can be checked
 * later: changing or deleting an old entry breaks every hash after it.
 *
 * What this does and does not prove: anyone holding a head hash from an earlier day
 * can see that the history up to it is unchanged. Without such a copy kept outside
 * this database, the operator could still rebuild a whole chain. Publishing head
 * hashes somewhere independent is the step that closes that gap.
 */
import { verifyChain, entryHash, GENESIS_HASH, type ChainCheck, type ChainEntry } from "@trademind/shared/record/ledger";
import type { Pool, PoolClient } from "pg";
import { getPool } from "../market-data-store";

type Db = Pick<PoolClient, "query">;
type Candidate = { kind: string; sourceKey: string; at: Date; payload: Record<string, unknown> };

/** Most entries sealed for one deployment in one run, so a first run on a long history stays quick. */
export const SEAL_BATCH = 500;

/** Postgres cannot store a NUL character in JSON text; one stray character must not stop a record being sealed. */
function clean(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/\u0000/g, "");
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/\u0000/g, ""), clean(item)]));
  return value;
}

const iso = (value: Date | string | null) => (value === null ? null : new Date(value).toISOString());

/** Everything about a deployment that is not yet sealed, oldest first. */
async function candidates(db: Db, deploymentId: string, sealed: Set<string>): Promise<Candidate[]> {
  const found: Candidate[] = [];
  const add = (candidate: Candidate) => {
    if (!sealed.has(candidate.sourceKey)) found.push(candidate);
  };

  const deployment = (
    await db.query<{ id: string; name: string; mode: string; instruments: string[]; activated_at: Date; version_id: string; definition_hash: string }>(
      `SELECT d.id, d.name, d.mode, d.instruments, d.activated_at, d.version_id, v.definition_hash
         FROM strategy_deployments d JOIN tester_strategy_versions v ON v.id = d.version_id WHERE d.id = $1`,
      [deploymentId],
    )
  ).rows[0];
  if (!deployment) return [];
  add({
    kind: "locked",
    sourceKey: "locked",
    at: deployment.activated_at,
    payload: { name: deployment.name, mode: deployment.mode, instruments: deployment.instruments, versionId: deployment.version_id, definitionHash: deployment.definition_hash, activatedAt: iso(deployment.activated_at) },
  });

  const events = await db.query<{ id: string; kind: string; detail: unknown; created_at: Date; from_version_id: string | null; to_version_id: string | null }>(
    "SELECT id, kind, detail, created_at, from_version_id, to_version_id FROM deployment_events WHERE deployment_id = $1 ORDER BY id",
    [deploymentId],
  );
  for (const row of events.rows) {
    if (row.kind === "activated") continue; // The "locked" entry already says it.
    add({ kind: "event", sourceKey: `event:${row.id}`, at: row.created_at, payload: { event: row.kind, detail: row.detail ?? {}, fromVersionId: row.from_version_id, toVersionId: row.to_version_id, at: iso(row.created_at) } });
  }

  const signals = await db.query<{
    id: string; version_id: string; symbol: string; direction: string; entry_timeframe: string; signal_time: Date; generated_at: Date;
    entry_reference: string; stop_loss: string; take_profit: string | null; risk_reward: string | null; status: string; status_reason: string | null;
  }>(
    `SELECT id, version_id, symbol, direction, entry_timeframe, signal_time, generated_at, entry_reference::text, stop_loss::text,
            take_profit::text, risk_reward::text, status, status_reason
       FROM strategy_signals WHERE deployment_id = $1 ORDER BY generated_at, id`,
    [deploymentId],
  );
  for (const row of signals.rows) {
    add({
      kind: "signal",
      sourceKey: `signal:${row.id}`,
      at: row.generated_at,
      payload: { symbol: row.symbol, direction: row.direction, timeframe: row.entry_timeframe, signalTime: iso(row.signal_time), generatedAt: iso(row.generated_at), entry: row.entry_reference, stop: row.stop_loss, target: row.take_profit, rewardRisk: row.risk_reward, versionId: row.version_id },
    });
    // Skipped signals stay on the record: leaving out what the strategy did not take is how records get flattered.
    if (row.status === "SKIPPED") add({ kind: "signal_skipped", sourceKey: `signal_skipped:${row.id}`, at: row.generated_at, payload: { symbol: row.symbol, signalTime: iso(row.signal_time), reason: row.status_reason ?? "" } });
  }

  const paper = await db.query<{
    id: string; symbol: string; side: string; size_lots: string; entry_price: string; stop_price: string; target_price: string | null; risk_usd: string | null;
    status: string; opened_at: Date; closed_at: Date | null; close_price: string | null; pnl_usd: string | null; exit_reason: string | null; financing_usd: string | null; commission_usd: string | null;
  }>(
    `SELECT id, symbol, side, size_lots::text, entry_price::text, stop_price::text, target_price::text, risk_usd::text, status, opened_at, closed_at,
            close_price::text, pnl_usd::text, exit_reason, financing_usd::text, commission_usd::text
       FROM paper_trades WHERE deployment_id = $1 ORDER BY opened_at, id`,
    [deploymentId],
  );
  for (const row of paper.rows) {
    add({ kind: "trade_opened", sourceKey: `paper_opened:${row.id}`, at: row.opened_at, payload: { venue: "paper", symbol: row.symbol, side: row.side, size: row.size_lots, entry: row.entry_price, stop: row.stop_price, target: row.target_price, riskUsd: row.risk_usd, openedAt: iso(row.opened_at) } });
    if (row.status === "CLOSED" && row.closed_at) {
      add({ kind: "trade_closed", sourceKey: `paper_closed:${row.id}`, at: row.closed_at, payload: { venue: "paper", symbol: row.symbol, tradeSource: `paper_opened:${row.id}`, closePrice: row.close_price, pnlUsd: row.pnl_usd, riskUsd: row.risk_usd, exitReason: row.exit_reason, financingUsd: row.financing_usd, commissionUsd: row.commission_usd, closedAt: iso(row.closed_at) } });
    }
  }

  const orders = await db.query<{
    id: string; symbol: string; direction: string; units: string; planned_entry: string; stop_loss: string; take_profit: string | null; risk_amount: string; account_currency: string;
    state: string; fill_price: string | null; close_price: string | null; realized_pnl: string | null; exit_reason: string | null; error: string | null;
    filled_at: Date | null; closed_at: Date | null; updated_at: Date;
  }>(
    `SELECT id, symbol, direction, units::text, planned_entry::text, stop_loss::text, take_profit::text, risk_amount::text, account_currency, state,
            fill_price::text, close_price::text, realized_pnl::text, exit_reason, error, filled_at, closed_at, updated_at
       FROM order_intents WHERE deployment_id = $1 ORDER BY created_at, id`,
    [deploymentId],
  );
  for (const row of orders.rows) {
    if (row.filled_at) {
      add({ kind: "trade_opened", sourceKey: `order_opened:${row.id}`, at: row.filled_at, payload: { venue: "broker", symbol: row.symbol, side: row.direction, size: row.units, planned: row.planned_entry, entry: row.fill_price, stop: row.stop_loss, target: row.take_profit, riskAmount: row.risk_amount, currency: row.account_currency, openedAt: iso(row.filled_at) } });
    }
    if (row.state === "closed" && row.closed_at) {
      add({ kind: "trade_closed", sourceKey: `order_closed:${row.id}`, at: row.closed_at, payload: { venue: "broker", symbol: row.symbol, tradeSource: `order_opened:${row.id}`, closePrice: row.close_price, pnl: row.realized_pnl, riskAmount: row.risk_amount, currency: row.account_currency, exitReason: row.exit_reason, closedAt: iso(row.closed_at) } });
    } else if (["rejected", "expired", "failed", "cancelled"].includes(row.state)) {
      add({ kind: "order_not_taken", sourceKey: `order_not_taken:${row.id}`, at: row.updated_at, payload: { symbol: row.symbol, side: row.direction, state: row.state, reason: (row.error ?? "").slice(0, 200) } });
    }
  }

  // The lock always comes first: it is the record of what the strategy was before anything it did.
  const rank = (item: Candidate) => (item.kind === "locked" ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b) || a.at.getTime() - b.at.getTime() || a.sourceKey.localeCompare(b.sourceKey));
}

/** Seals whatever is new for one deployment. Returns how many entries were added. */
export async function sealDeployment(deploymentId: string, pool: Pick<Pool, "connect"> = getPool(), now: Date = new Date()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // One sealer per deployment at a time, so two overlapping runs cannot fork the chain.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`track-record:${deploymentId}`]);
    const owner = await client.query<{ user_id: string }>("SELECT user_id FROM strategy_deployments WHERE id = $1", [deploymentId]);
    if (!owner.rows[0]) {
      await client.query("ROLLBACK");
      return 0;
    }
    const known = await client.query<{ source_key: string }>("SELECT source_key FROM track_record_entries WHERE deployment_id = $1", [deploymentId]);
    const fresh = (await candidates(client, deploymentId, new Set(known.rows.map((row) => row.source_key))))
      .slice(0, SEAL_BATCH)
      .map((item) => ({ ...item, payload: clean(item.payload) as Record<string, unknown> }));
    const last = (await client.query<{ seq: number; entry_hash: string }>("SELECT seq, entry_hash FROM track_record_entries WHERE deployment_id = $1 ORDER BY seq DESC LIMIT 1", [deploymentId])).rows[0];
    let seq = last?.seq ?? 0;
    let prevHash = last?.entry_hash ?? GENESIS_HASH;
    const recordedAt = new Date(Math.floor(now.getTime())).toISOString();
    for (const item of fresh) {
      seq += 1;
      const hash = entryHash({ deploymentId, seq, kind: item.kind, sourceKey: item.sourceKey, payload: item.payload, recordedAt, prevHash });
      await client.query(
        `INSERT INTO track_record_entries (deployment_id, user_id, seq, kind, source_key, payload, recorded_at, prev_hash, entry_hash)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
        [deploymentId, owner.rows[0].user_id, seq, item.kind, item.sourceKey, JSON.stringify(item.payload), recordedAt, prevHash, hash],
      );
      prevHash = hash;
    }
    await client.query("COMMIT");
    return fresh.length;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Seals every deployment that is running, or stopped recently enough to still be closing trades. */
export async function sealAll(pool: Pick<Pool, "connect" | "query"> = getPool(), now: Date = new Date()) {
  const ids = await pool.query<{ id: string }>(
    "SELECT id FROM strategy_deployments WHERE status <> 'stopped' OR stopped_at > $1::timestamptz - interval '7 days' ORDER BY id",
    [now.toISOString()],
  );
  let entries = 0;
  const errors: string[] = [];
  for (const row of ids.rows) {
    try {
      entries += await sealDeployment(row.id, pool, now);
    } catch (error) {
      errors.push(`${row.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { deployments: ids.rows.length, entries, errors };
}

type EntryRow = { seq: number; kind: string; source_key: string; payload: Record<string, unknown>; recorded_at: Date; prev_hash: string; entry_hash: string };
const toChainEntry = (row: EntryRow): ChainEntry => ({ seq: row.seq, kind: row.kind, sourceKey: row.source_key, payload: row.payload, recordedAt: row.recorded_at.toISOString(), prevHash: row.prev_hash, entryHash: row.entry_hash });

export type RecordSummary = { entries: number; head: string | null; sealedSince: string | null; lastSealed: string | null; check: ChainCheck };

/** Reads a deployment's chain back from the database and checks it. */
export async function verifyDeployment(deploymentId: string, db: Db = getPool()): Promise<RecordSummary> {
  const rows = await db.query<EntryRow>(
    "SELECT seq, kind, source_key, payload, recorded_at, prev_hash, entry_hash FROM track_record_entries WHERE deployment_id = $1 ORDER BY seq",
    [deploymentId],
  );
  const entries = rows.rows.map(toChainEntry);
  const check = verifyChain(deploymentId, entries);
  return { entries: entries.length, head: entries.at(-1)?.entryHash ?? null, sealedSince: entries[0]?.recordedAt ?? null, lastSealed: entries.at(-1)?.recordedAt ?? null, check };
}

/** Entries the owner may read (their own deployments only). */
export async function ownerEntries(userId: string, deploymentId: string, limit = 200, db: Db = getPool()) {
  const rows = await db.query<EntryRow>(
    `SELECT seq, kind, source_key, payload, recorded_at, prev_hash, entry_hash FROM track_record_entries
      WHERE user_id = $1 AND deployment_id = $2 ORDER BY seq DESC LIMIT $3`,
    [userId, deploymentId, Math.min(Math.max(limit, 1), 1000)],
  );
  return rows.rows.map(toChainEntry);
}

/** The owner's whole chain, oldest first, so it can be checked from the start. */
export async function ownerChain(userId: string, deploymentId: string, db: Db = getPool()) {
  const rows = await db.query<EntryRow>(
    `SELECT seq, kind, source_key, payload, recorded_at, prev_hash, entry_hash FROM track_record_entries
      WHERE user_id = $1 AND deployment_id = $2 ORDER BY seq LIMIT 50000`,
    [userId, deploymentId],
  );
  return rows.rows.map(toChainEntry);
}
