// Applies packages/database/migrations/*.sql in filename order and records each
// one in schema_migrations, so every environment can be brought up to date with
// a single command and nothing is ever applied twice.
//
// Databases created before this runner existed had 001-011 applied by hand.
// Several of those files contain data fixes (UPDATE ...) that must not run a
// second time, so such a database is "baselined" once: the files up to a given
// number are recorded as applied without being executed.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

// Arbitrary constant; keeps two deploys from migrating at the same time.
const MIGRATION_LOCK_KEY = 7_143_001;
const FILE_PATTERN = /^(\d{3})_[a-z0-9_]+\.sql$/;

export class MigrationError extends Error {
  constructor(message) {
    super(message);
    this.name = "MigrationError";
  }
}

export function checksum(sql) {
  // Line endings are normalised so a Windows checkout has the same checksum.
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

export async function loadMigrationFiles(dir = MIGRATIONS_DIR) {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  const seen = new Set();
  const files = [];
  for (const name of names) {
    const match = FILE_PATTERN.exec(name);
    if (!match) throw new MigrationError(`Migration file name "${name}" must look like 012_short_name.sql.`);
    if (seen.has(match[1])) throw new MigrationError(`Two migrations share the number ${match[1]}.`);
    seen.add(match[1]);
    const sql = await readFile(path.join(dir, name), "utf8");
    files.push({ number: Number(match[1]), name, sql, checksum: checksum(sql) });
  }
  return files;
}

/**
 * Pure planning step: which files still need to run, given what is recorded.
 * A recorded migration whose file changed afterwards is an error, because the
 * database no longer matches the code that describes it.
 */
export function planMigrations(files, applied) {
  const byName = new Map(applied.map((row) => [row.name, row]));
  // Rows recorded by an earlier tool have no checksum; they are adopted as-is.
  const changed = files.filter(
    (file) => byName.has(file.name) && byName.get(file.name).checksum !== null && byName.get(file.name).checksum !== file.checksum,
  );
  if (changed.length > 0) {
    throw new MigrationError(
      `Already-applied migrations were edited: ${changed.map((file) => file.name).join(", ")}. ` +
        "Add a new migration instead of changing one that has run.",
    );
  }
  const known = new Set(files.map((file) => file.name));
  const missing = applied.filter((row) => !known.has(row.name));
  // Only migrations this runner recorded must still exist; older tools' rows may not match file names.
  const ownMissing = missing.filter((row) => row.checksum !== null);
  if (ownMissing.length > 0) {
    throw new MigrationError(`Recorded migrations have no file: ${ownMissing.map((row) => row.name).join(", ")}.`);
  }
  return files.filter((file) => !byName.has(file.name));
}

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    checksum text,
    baselined boolean NOT NULL DEFAULT false,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`;

// A schema_migrations table made by an earlier tool has only name and
// applied_at; add this runner's columns. Its rows keep a null checksum.
const UPGRADE_TABLE_SQL = `
  ALTER TABLE schema_migrations
    ADD COLUMN IF NOT EXISTS checksum text,
    ADD COLUMN IF NOT EXISTS baselined boolean NOT NULL DEFAULT false`;

/**
 * @param {object} options
 * @param {import("pg").PoolClient} options.client  a dedicated connection
 * @param {number} [options.baseline]  record files up to this number as applied without running them
 * @param {boolean} [options.dryRun]
 * @param {(line: string) => void} [options.log]
 */
export async function runMigrations({ client, baseline, dryRun = false, log = console.log, dir = MIGRATIONS_DIR }) {
  const files = await loadMigrationFiles(dir);
  await client.query(CREATE_TABLE_SQL);
  await client.query(UPGRADE_TABLE_SQL);
  const lock = await client.query("SELECT pg_try_advisory_lock($1) AS locked", [MIGRATION_LOCK_KEY]);
  if (!lock.rows[0]?.locked) throw new MigrationError("Another migration run holds the lock. Try again shortly.");

  try {
    const applied = (await client.query("SELECT name, checksum FROM schema_migrations ORDER BY name")).rows;

    if (applied.length === 0 && baseline === undefined) {
      const existing = await client.query("SELECT to_regclass('public.auth_users') IS NOT NULL AS exists");
      if (existing.rows[0]?.exists) {
        throw new MigrationError(
          "This database already has tables but no migration history. If 001-011 were applied by hand, " +
            "run `npm run db:migrate -- --baseline 11` once, then `npm run db:migrate`.",
        );
      }
    }

    const pending = planMigrations(files, applied);
    const known = new Set(files.map((file) => file.name));
    for (const row of applied) {
      if (row.checksum === null && !known.has(row.name)) log(`note       ${row.name} was recorded by an earlier tool and has no matching file`);
    }
    const result = { baselined: [], applied: [] };

    for (const file of pending) {
      const baselineThis = baseline !== undefined && file.number <= baseline;
      if (dryRun) {
        log(`${baselineThis ? "would baseline" : "would apply"}  ${file.name}`);
        continue;
      }
      await client.query("BEGIN");
      try {
        if (!baselineThis) await client.query(file.sql);
        await client.query(
          "INSERT INTO schema_migrations (name, checksum, baselined) VALUES ($1, $2, $3)",
          [file.name, file.checksum, baselineThis],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new MigrationError(`${file.name} failed and was rolled back: ${error.message}`);
      }
      (baselineThis ? result.baselined : result.applied).push(file.name);
      log(`${baselineThis ? "baselined" : "applied  "}  ${file.name}`);
    }

    if (pending.length === 0) log("Database is up to date.");
    return result;
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);
  }
}
