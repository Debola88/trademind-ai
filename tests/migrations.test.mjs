import assert from "node:assert/strict";
import test from "node:test";
import { migrationNumber, migrationStatus, runMigrations, sortMigrations } from "../scripts/lib/migrations.mjs";

function fakeClient({ applied = [], tables = 0, failOn = null } = {}) {
  const log = [];
  const done = new Set(applied);
  return {
    log,
    done,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, " ").trim();
      log.push(s.split(" ").slice(0, 3).join(" ") + (params[0] && typeof params[0] === "string" ? ` ${params[0]}` : ""));
      if (failOn && s.includes(failOn)) throw new Error("boom");
      if (/^SELECT name FROM schema_migrations/.test(s)) return { rows: [...done].map((name) => ({ name })) };
      if (/to_regclass/.test(s)) return { rows: [{ t: done.size ? "schema_migrations" : null }] };
      if (/information_schema/.test(s)) return { rows: [{ n: tables }] };
      if (/^INSERT INTO schema_migrations/.test(s)) done.add(params[0]);
      return { rows: [] };
    },
  };
}
const files = ["001_a.sql", "002_b.sql", "003_c.sql"].map((name) => ({ name, sql: `-- ${name}` }));

test("file names are ordered and malformed ones are rejected", () => {
  assert.deepEqual(sortMigrations(["010_x.sql", "002_b.sql", "notes.txt"]), ["002_b.sql", "010_x.sql"]);
  assert.throws(() => sortMigrations(["12_bad.sql"]), /012_description/);
  assert.equal(migrationNumber("011_account_lifecycle.sql"), 11);
});

test("a fresh database gets every migration once, in order, each in a transaction", async () => {
  const client = fakeClient();
  const result = await runMigrations(client, files);
  assert.deepEqual(result.applied, ["001_a.sql", "002_b.sql", "003_c.sql"]);
  assert.equal(client.log.filter((l) => l === "BEGIN").length, 3);
  assert.equal(client.log.filter((l) => l === "COMMIT").length, 3);
  assert.deepEqual((await runMigrations(client, files)).applied, [], "a second run does nothing");
});

test("only pending migrations run", async () => {
  const client = fakeClient({ applied: ["001_a.sql", "002_b.sql"] });
  assert.deepEqual((await runMigrations(client, files)).applied, ["003_c.sql"]);
});

test("a failure rolls back, records nothing, and stops", async () => {
  const client = fakeClient({ failOn: "-- 002_b.sql" });
  await assert.rejects(runMigrations(client, files), /002_b.sql failed and was rolled back: boom/);
  assert.ok(client.done.has("001_a.sql"));
  assert.ok(!client.done.has("002_b.sql") && !client.done.has("003_c.sql"));
  assert.ok(client.log.includes("ROLLBACK"));
  assert.ok(client.log.some((l) => l.includes("pg_advisory_unlock")), "the lock is released");
});

test("a database with tables but no history is refused until baselined", async () => {
  const client = fakeClient({ tables: 12 });
  await assert.rejects(runMigrations(client, files), /no migration history.*--baseline/s);
  assert.equal(client.done.size, 0);
});

test("baseline records migrations up to a number without running them", async () => {
  const client = fakeClient({ tables: 12 });
  const result = await runMigrations(client, files, { baseline: 2 });
  assert.deepEqual(result.recorded, ["001_a.sql", "002_b.sql"]);
  assert.ok(!client.log.includes("BEGIN"));
  assert.deepEqual((await runMigrations(client, files)).applied, ["003_c.sql"]);
});

test("status reads only", async () => {
  const client = fakeClient({ applied: ["001_a.sql"] });
  const status = await migrationStatus(client, files.map((f) => f.name));
  assert.deepEqual(status.pending, ["002_b.sql", "003_c.sql"]);
  assert.ok(!client.log.some((l) => /^(INSERT|CREATE|BEGIN)/.test(l)));
});
