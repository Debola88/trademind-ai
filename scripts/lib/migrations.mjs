// Applies the SQL files in packages/database/migrations once each, in order.
// The database client is passed in so the logic can be tested without Postgres.

const FILE_PATTERN = /^(\d{3})_[a-z0-9_]+\.sql$/;
const LOCK_ID = 727274; // arbitrary, fixed: stops two runners applying at once

export function migrationNumber(name) {
  const match = FILE_PATTERN.exec(name);
  return match ? Number(match[1]) : null;
}

export function sortMigrations(names) {
  const bad = names.filter((name) => name.endsWith(".sql") && migrationNumber(name) === null);
  if (bad.length) throw new Error(`Migration files must look like 012_description.sql: ${bad.join(", ")}`);
  return names.filter((name) => migrationNumber(name) !== null).sort();
}

export async function migrationStatus(client, names) {
  const exists = (await client.query("SELECT to_regclass('public.schema_migrations') AS t")).rows[0].t;
  const applied = new Set(
    exists ? (await client.query("SELECT name FROM schema_migrations")).rows.map((row) => row.name) : [],
  );
  return {
    applied: names.filter((name) => applied.has(name)),
    pending: names.filter((name) => !applied.has(name)),
    tracked: Boolean(exists),
  };
}

/**
 * files: [{ name, sql }] in order. baseline: a number; every migration up to it is
 * recorded as already applied without running (for databases set up by hand).
 */
export async function runMigrations(client, files, { baseline = null, log = () => {} } = {}) {
  const names = files.map((file) => file.name);
  await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const applied = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((row) => row.name));

    if (baseline !== null) {
      const recorded = [];
      for (const name of names) {
        if (migrationNumber(name) <= baseline && !applied.has(name)) {
          await client.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [name]);
          applied.add(name);
          recorded.push(name);
          log(`recorded as applied (not run): ${name}`);
        }
      }
      return { applied: [], recorded };
    }

    if (applied.size === 0) {
      const existing = Number(
        (
          await client.query(
            "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'schema_migrations'",
          )
        ).rows[0].n,
      );
      if (existing > 0) {
        throw new Error(
          `This database already has ${existing} tables but no migration history. Check which migrations were applied, ` +
            "then record them with: npm run db:migrate -- --baseline <last applied number>",
        );
      }
    }

    const done = [];
    for (const file of files) {
      if (applied.has(file.name)) continue;
      log(`applying ${file.name}`);
      await client.query("BEGIN");
      try {
        await client.query(file.sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file.name]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`${file.name} failed and was rolled back: ${error instanceof Error ? error.message : error}`);
      }
      done.push(file.name);
    }
    return { applied: done, recorded: [] };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]);
  }
}
