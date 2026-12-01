import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { checksum, loadMigrationFiles, MigrationError, planMigrations, runMigrations } from "../packages/database/migrate.mjs";
import { decryptSecret, encryptSecret, keyringFromEnv, needsReencryption } from "../apps/api/src/lib/crypto.ts";
import { isEnabled } from "../packages/shared/src/flags.mjs";
import { runJob } from "../apps/api/src/lib/jobs/runner.ts";

// ---------------------------------------------------------------- migrations

async function migrationsDir(files) {
  const dir = await mkdtemp(path.join(tmpdir(), "migrations-"));
  for (const [name, sql] of Object.entries(files)) await writeFile(path.join(dir, name), sql);
  return dir;
}

function migrationClient({ applied = [], hasTables = false, failOn } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push(sql.trim().split(/\s+/).slice(0, 3).join(" "));
      if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sql.startsWith("SELECT name, checksum")) return { rows: applied };
      if (sql.includes("to_regclass")) return { rows: [{ exists: hasTables }] };
      if (failOn && sql === failOn) throw new Error("syntax error");
      if (sql.startsWith("INSERT INTO schema_migrations")) applied.push({ name: params[0], checksum: params[1] });
      return { rows: [] };
    },
  };
}

test("the real migration folder is well formed and numbered without gaps", async () => {
  const files = await loadMigrationFiles();
  files.forEach((file, index) => assert.equal(file.number, index + 1, `${file.name} is out of sequence`));
});

test("checksums ignore Windows line endings", () => {
  assert.equal(checksum("SELECT 1;\r\nSELECT 2;\r\n"), checksum("SELECT 1;\nSELECT 2;\n"));
});

test("planMigrations returns only files that have not been recorded", () => {
  const files = [{ name: "001_a.sql", checksum: "x" }, { name: "002_b.sql", checksum: "y" }];
  assert.deepEqual(planMigrations(files, [{ name: "001_a.sql", checksum: "x" }]).map((f) => f.name), ["002_b.sql"]);
});

test("planMigrations refuses when an applied migration was edited", () => {
  const files = [{ name: "001_a.sql", checksum: "changed" }];
  assert.throws(() => planMigrations(files, [{ name: "001_a.sql", checksum: "original" }]), MigrationError);
});

test("rows from an earlier migration tool (no checksum) are adopted, not treated as edits", () => {
  const files = [{ name: "001_a.sql", checksum: "x" }, { name: "002_b.sql", checksum: "y" }];
  const applied = [{ name: "001_a.sql", checksum: null }, { name: "011_old_name.sql", checksum: null }];
  assert.deepEqual(planMigrations(files, applied).map((f) => f.name), ["002_b.sql"]);
  assert.throws(() => planMigrations(files, [{ name: "009_gone.sql", checksum: "z" }]), /no file/);
});

test("an untracked database with tables must be baselined first", async () => {
  const dir = await migrationsDir({ "001_a.sql": "SELECT 1;" });
  await assert.rejects(runMigrations({ client: migrationClient({ hasTables: true }), dir, log() {} }), /--baseline/);
});

test("baselining records old files without running them, then applies newer ones", async () => {
  const dir = await migrationsDir({ "001_a.sql": "UPDATE old_data;", "002_b.sql": "CREATE TABLE b ();" });
  const client = migrationClient({ hasTables: true });
  const result = await runMigrations({ client, dir, baseline: 1, log() {} });
  assert.deepEqual(result, { baselined: ["001_a.sql"], applied: ["002_b.sql"] });
  assert.ok(!client.calls.includes("UPDATE old_data;"));
  assert.ok(client.calls.includes("CREATE TABLE b"));
});

test("a failing migration is rolled back and reported by name", async () => {
  const dir = await migrationsDir({ "001_a.sql": "BROKEN SQL" });
  const client = migrationClient({ failOn: "BROKEN SQL" });
  await assert.rejects(runMigrations({ client, dir, log() {} }), /001_a\.sql failed/);
  assert.ok(client.calls.includes("ROLLBACK"));
});

// ---------------------------------------------------------------- encryption

const key = (byte) => Buffer.alloc(32, byte).toString("base64");

test("secrets round-trip and are bound to their context", () => {
  const keyring = keyringFromEnv({ APP_ENCRYPTION_KEY: key(1) });
  const sealed = encryptSecret("oanda-token-123", "broker:abc", keyring);
  assert.match(sealed, /^enc1\.k1\./);
  assert.equal(decryptSecret(sealed, "broker:abc", keyring), "oanda-token-123");
  assert.throws(() => decryptSecret(sealed, "broker:other", keyring));
});

test("values sealed with a previous key still open after rotation", () => {
  const old = keyringFromEnv({ APP_ENCRYPTION_KEY: key(1), APP_ENCRYPTION_KEY_ID: "k1" });
  const sealed = encryptSecret("secret", "ctx", old);
  const rotated = keyringFromEnv({ APP_ENCRYPTION_KEY: key(2), APP_ENCRYPTION_KEY_ID: "k2", APP_ENCRYPTION_PREVIOUS_KEYS: `k1:${key(1)}` });
  assert.equal(decryptSecret(sealed, "ctx", rotated), "secret");
  assert.equal(needsReencryption(sealed, rotated), true);
});

test("a short or missing key is rejected with a clear message", () => {
  assert.throws(() => keyringFromEnv({}), /APP_ENCRYPTION_KEY is not set/);
  assert.throws(() => keyringFromEnv({ APP_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }), /32 bytes/);
});

// ---------------------------------------------------------------- flags

test("flags default off and read the environment at call time", () => {
  assert.equal(isEnabled("liveExecution", {}), false);
  assert.equal(isEnabled("liveExecution", { LIVE_EXECUTION_ENABLED: "true" }), true);
  assert.throws(() => isEnabled("nope", {}), /Unknown feature flag/);
});

// ---------------------------------------------------------------- jobs

function jobClient({ locked = true } = {}) {
  const calls = [];
  return {
    calls,
    released: false,
    async query(sql, params = []) {
      calls.push({ sql: sql.trim(), params });
      if (sql.includes("pg_try_advisory_lock")) return { rows: [{ locked }] };
      if (sql.startsWith("INSERT INTO job_runs")) return { rows: [{ id: "7" }] };
      return { rows: [], rowCount: 0 };
    },
    release() {
      this.released = true;
    },
  };
}

test("a job records success, releases its lock and its connection", async () => {
  const client = jobClient();
  const job = { name: "demo", description: "", run: async ({ log }) => (log("hello"), { processed: 3 }) };
  const outcome = await runJob(job, { connect: async () => client });
  assert.equal(outcome.status, "succeeded");
  assert.deepEqual(outcome.summary, { processed: 3 });
  assert.ok(client.calls.some((call) => call.sql.includes("status = 'succeeded'")));
  assert.ok(client.calls.some((call) => call.sql.includes("pg_advisory_unlock")));
  assert.equal(client.released, true);
});

test("a job already running elsewhere is skipped", async () => {
  const client = jobClient({ locked: false });
  const outcome = await runJob({ name: "demo", description: "", run: async () => ({}) }, { connect: async () => client });
  assert.equal(outcome.status, "skipped");
  assert.equal(client.released, true);
});

test("a failing job is recorded as failed and still unlocks", async () => {
  const client = jobClient();
  const outcome = await runJob(
    { name: "demo", description: "", run: async () => { throw new Error("broker down"); } },
    { connect: async () => client },
  );
  assert.equal(outcome.status, "failed");
  assert.equal(outcome.error, "broker down");
  assert.ok(client.calls.some((call) => call.sql.includes("pg_advisory_unlock")));
});
