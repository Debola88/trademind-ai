import assert from "node:assert/strict";
import test from "node:test";
import {
  assertReportShape,
  authorizeRunDownload,
  completeRun,
  createStrategy,
  deleteStrategy,
  failRun,
  hashDefinition,
  listRuns,
  RUN_WINDOW_MS,
  startRun,
  TesterError,
  updateStrategy,
} from "../apps/api/src/lib/tester-store.ts";
import { getPreset } from "../packages/shared/src/strategy-dsl/presets.mjs";
import { assertValidStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";

const definition = getPreset("ema-breakout-swing").definition;
const USER = "11111111-1111-1111-1111-111111111111";

function fakeDb(handlers = []) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      for (const [pattern, reply] of handlers) {
        if (pattern.test(sql)) return typeof reply === "function" ? reply(params) : reply;
      }
      return { rows: [], rowCount: 0 };
    },
  };
}
const statements = (db) =>
  db.calls.map((call) => call.sql.replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" "));
const now = new Date("2026-11-03T10:00:00.000Z");
const strategyRow = { id: "s1", name: "50 EMA breakout (swing)", definition, created_at: now, updated_at: now };

test("saving a strategy validates it first and applies the plan cap in the same statement", async () => {
  const db = fakeDb([[/INSERT INTO tester_strategies/, { rows: [strategyRow], rowCount: 1 }]]);
  const saved = await createStrategy(USER, definition, 2, db);
  assert.equal(saved.id, "s1");
  assert.equal(saved.createdAt, now.toISOString());
  assert.match(db.calls[0].sql, /COUNT\(\*\) FROM tester_strategies WHERE user_id = \$1\) < \$4/);
  assert.deepEqual(db.calls[0].params.slice(0, 2), [USER, "50 EMA breakout (swing)"]);
  assert.equal(db.calls[0].params[3], 2);

  const unlimited = fakeDb([[/INSERT INTO tester_strategies/, { rows: [strategyRow], rowCount: 1 }]]);
  await createStrategy(USER, definition, null, unlimited);
  assert.equal(unlimited.calls[0].params[3], null);

  const untouched = fakeDb();
  await assert.rejects(createStrategy(USER, { nope: true }, 2, untouched), /Invalid strategy definition/);
  assert.equal(untouched.calls.length, 0);
});

test("a full plan cap is reported with the limit", async () => {
  const db = fakeDb([[/INSERT INTO tester_strategies/, { rows: [], rowCount: 0 }]]);
  await assert.rejects(createStrategy(USER, definition, 2, db), (error) => {
    assert.ok(error instanceof TesterError);
    assert.equal(error.status, 403);
    assert.match(error.message, /allows 2 saved strategies/);
    return true;
  });
  await assert.rejects(createStrategy(USER, definition, 1, db), /allows 1 saved strategy\./);
});

test("updates and deletes are scoped to the owner", async () => {
  const db = fakeDb([
    [/UPDATE tester_strategies/, { rows: [strategyRow], rowCount: 1 }],
    [/DELETE FROM tester_strategies/, { rows: [], rowCount: 1 }],
  ]);
  assert.equal((await updateStrategy(USER, "s1", definition, db)).id, "s1");
  assert.deepEqual(db.calls[0].params.slice(0, 2), ["s1", USER]);
  assert.equal(await deleteStrategy(USER, "s1", db), true);
  assert.deepEqual(db.calls[1].params, ["s1", USER]);

  const missing = fakeDb();
  assert.equal(await updateStrategy(USER, "s9", definition, missing), null);
  assert.equal(await deleteStrategy(USER, "s9", missing), false);
});

test("starting a test registers the exact version and a run inside one transaction", async () => {
  const db = fakeDb([
    [/COUNT\(\*\)::text/, { rows: [{ count: "2" }] }],
    [/INSERT INTO tester_strategy_versions/, { rows: [{ id: "v1" }] }],
    [/INSERT INTO tester_runs/, { rows: [{ id: "r1" }] }],
  ]);
  const started = await startRun(
    { userId: USER, definition, pairs: ["EUR/USD"], settings: { testDays: 60 }, testsPerMonth: 5 },
    db,
  );
  assert.deepEqual(started, { runId: "r1", used: 3, limit: 5 });
  assert.deepEqual(statements(db), [
    "BEGIN",
    "SELECT pg_advisory_xact_lock(hashtext($1))",
    "SELECT COUNT(*)::text AS",
    "INSERT INTO tester_strategy_versions",
    "INSERT INTO tester_runs",
    "COMMIT",
  ]);
  // The hash is of the normalised rules (defaults filled in).
  assert.equal(db.calls[3].params[3], hashDefinition(assertValidStrategy(definition)));
  assert.deepEqual(JSON.parse(db.calls[3].params[2]), assertValidStrategy(definition));
  const runParams = db.calls[4].params;
  assert.deepEqual([runParams[0], runParams[1], runParams[2]], [USER, "v1", ["EUR/USD"]]);
});

test("a user at their monthly limit is refused and nothing is recorded", async () => {
  const db = fakeDb([[/COUNT\(\*\)::text/, { rows: [{ count: "5" }] }]]);
  await assert.rejects(
    startRun({ userId: USER, definition, pairs: ["EUR/USD"], settings: { testDays: 60 }, testsPerMonth: 5 }, db),
    (error) => error instanceof TesterError && error.status === 403 && /used all 5 tests/.test(error.message),
  );
  assert.ok(statements(db).includes("ROLLBACK"));
  assert.equal(db.calls.some((call) => /INSERT INTO/.test(call.sql)), false);
});

test("unlimited plans skip the limit, and abandoned or failed runs do not use a credit", async () => {
  const db = fakeDb([
    [/COUNT\(\*\)::text/, { rows: [{ count: "9999" }] }],
    [/INSERT INTO tester_strategy_versions/, { rows: [{ id: "v1" }] }],
    [/INSERT INTO tester_runs/, { rows: [{ id: "r1" }] }],
  ]);
  const started = await startRun(
    { userId: USER, definition, pairs: ["EUR/USD", "GBP/USD"], settings: { testDays: 60 }, testsPerMonth: null },
    db,
  );
  assert.equal(started.limit, null);
  const countSql = db.calls.find((call) => /COUNT\(\*\)::text/.test(call.sql)).sql;
  assert.match(countSql, /status = 'completed'/);
  assert.match(countSql, /status = 'started' AND created_at > now\(\) - interval '2 hours'/);
  assert.doesNotMatch(countSql, /'failed'/);
});

test("bad requests are rejected before touching the database", async () => {
  const bad = async (changes, pattern, status) => {
    const db = fakeDb();
    await assert.rejects(
      startRun(
        { userId: USER, definition, pairs: ["EUR/USD"], settings: { testDays: 60 }, testsPerMonth: 5, ...changes },
        db,
      ),
      (error) => (status ? error.status === status : true) && pattern.test(error.message),
    );
    assert.equal(db.calls.length, 0);
  };
  await bad({ pairs: [] }, /between one and four/, 400);
  await bad({ pairs: ["EUR/USD", "EUR/USD"] }, /each only once/, 400);
  await bad({ pairs: ["EUR/CHF"] }, /supported markets/, 400);
  await bad({ pairs: ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "XAU/USD"] }, /between one and four/, 400);
  await bad({ settings: { testDays: 3 } }, /7 to 365/, 400);
  await bad({ settings: { testDays: 60.5 } }, /7 to 365/, 400);
  await bad({ definition: {} }, /Invalid strategy definition/);
});

test("a saved-strategy link must belong to the user", async () => {
  const db = fakeDb([[/COUNT\(\*\)::text/, { rows: [{ count: "0" }] }]]);
  await assert.rejects(
    startRun(
      {
        userId: USER,
        definition,
        pairs: ["EUR/USD"],
        settings: { testDays: 60 },
        testsPerMonth: 5,
        strategyId: "someone-elses",
      },
      db,
    ),
    (error) => error.status === 404,
  );
  assert.ok(statements(db).includes("ROLLBACK"));
});

test("an unexpected database error rolls the transaction back and is rethrown", async () => {
  const db = fakeDb([
    [
      /COUNT\(\*\)::text/,
      () => {
        throw new Error("connection lost");
      },
    ],
  ]);
  await assert.rejects(
    startRun({ userId: USER, definition, pairs: ["EUR/USD"], settings: { testDays: 60 }, testsPerMonth: 5 }, db),
    /connection lost/,
  );
  assert.ok(statements(db).includes("ROLLBACK"));
});

test("identical rules hash the same regardless of key order, and any change alters the hash", () => {
  const reordered = JSON.parse(JSON.stringify(definition));
  reordered.series = Object.fromEntries(Object.entries(reordered.series).reverse());
  assert.equal(hashDefinition(definition), hashDefinition(reordered));
  reordered.target = { type: "rr", r: 3 };
  assert.notEqual(hashDefinition(definition), hashDefinition(reordered));
});

test("rules written with or without their defaults count as the same version", async () => {
  const registered = async (input) => {
    const db = fakeDb([
      [/COUNT\(\*\)::text/, { rows: [{ count: "0" }] }],
      [/INSERT INTO tester_strategy_versions/, { rows: [{ id: "v1" }] }],
      [/INSERT INTO tester_runs/, { rows: [{ id: "r1" }] }],
    ]);
    await startRun({ userId: USER, definition: input, pairs: ["EUR/USD"], settings: { testDays: 60 }, testsPerMonth: null }, db);
    return db.calls[3].params[3];
  };
  const explicit = { ...definition, exits: { ...definition.exits, short: definition.exits.short }, filters: {}, risk: { riskPercent: 1 } };
  assert.equal(await registered(definition), await registered(explicit));
  const changed = { ...definition, risk: { riskPercent: 2 } };
  assert.notEqual(await registered(definition), await registered(changed));
});

test("candles are only served to an active, registered test for its own pairs and timeframes", () => {
  const run = {
    status: "started",
    pairs: ["EUR/USD"],
    entryTimeframe: "H1",
    createdAt: new Date(now.getTime() - 60_000),
  };
  const ask = (changes, request) => authorizeRunDownload({ ...run, ...changes }, request, now.getTime());

  assert.equal(ask({}, { symbol: "EUR/USD", timeframe: "H1" }).ok, true);
  assert.equal(ask({}, { symbol: "EUR/USD", timeframe: "D1" }).ok, true);
  assert.match(authorizeRunDownload(null, { symbol: "EUR/USD", timeframe: "H1" }).message, /Start a test first/);
  assert.match(ask({}, { symbol: "GBP/USD", timeframe: "H1" }).message, /not part of this test/);
  assert.match(ask({}, { symbol: "EUR/USD", timeframe: "M15" }).message, /M15 candles are not part/);
  assert.match(ask({ status: "completed" }, { symbol: "EUR/USD", timeframe: "H1" }).message, /no longer active/);
  assert.match(ask({ status: "failed" }, { symbol: "EUR/USD", timeframe: "H1" }).message, /no longer active/);
  assert.match(
    ask({ createdAt: new Date(now.getTime() - RUN_WINDOW_MS - 1) }, { symbol: "EUR/USD", timeframe: "H1" }).message,
    /no longer active/,
  );
});

test("only well-formed, reasonably sized reports are stored", async () => {
  const good = { tradeCount: 10, pooled: { trades: 10 }, gate: { passed: false, checks: [] } };
  assert.doesNotThrow(() => assertReportShape(good));
  for (const bad of [
    null,
    {},
    { ...good, tradeCount: "10" },
    { ...good, gate: { passed: "yes", checks: [] } },
    { ...good, gate: { passed: true } },
    { ...good, pooled: null },
  ]) {
    assert.throws(() => assertReportShape(bad), (error) => error.status === 400);
  }
  assert.throws(() => assertReportShape({ ...good, padding: "x".repeat(300_001) }), (error) => error.status === 413);

  const db = fakeDb([[/UPDATE tester_runs/, { rows: [{ id: "r1" }], rowCount: 1 }]]);
  await completeRun(USER, "r1", good, db);
  assert.match(db.calls[0].sql, /status = 'started'/);
  const stale = fakeDb([[/UPDATE tester_runs/, { rows: [], rowCount: 0 }]]);
  await assert.rejects(completeRun(USER, "r1", good, stale), (error) => error.status === 409);
  const untouched = fakeDb();
  await assert.rejects(completeRun(USER, "r1", { bad: true }, untouched), TesterError);
  assert.equal(untouched.calls.length, 0);
});

test("a failed run is recorded with a trimmed message and only while still started", async () => {
  const db = fakeDb();
  await failRun(USER, "r1", "The test failed.", db);
  assert.match(db.calls[0].sql, /status = 'failed', error = left\(\$3, 500\)/);
  assert.match(db.calls[0].sql, /status = 'started'/);
  assert.deepEqual(db.calls[0].params, ["r1", USER, "The test failed."]);
});

test("run history rows are summarised without loading full reports", async () => {
  const db = fakeDb([
    [
      /FROM tester_runs r JOIN/,
      {
        rows: [
          {
            id: "r1",
            status: "completed",
            name: "My EMA",
            entry_timeframe: "H1",
            pairs: ["EUR/USD"],
            test_days: "60",
            created_at: now,
            trade_count: "228",
            avg_r: "-0.185",
            gate_passed: false,
          },
          {
            id: "r2",
            status: "started",
            name: "Draft",
            entry_timeframe: "H4",
            pairs: ["GBP/USD", "USD/JPY"],
            test_days: null,
            created_at: now,
            trade_count: null,
            avg_r: null,
            gate_passed: null,
          },
        ],
      },
    ],
  ]);
  const runs = await listRuns(USER, 500, db);
  assert.equal(db.calls[0].params[1], 100);
  assert.doesNotMatch(db.calls[0].sql, /r\.report,/);
  assert.deepEqual(runs[0], {
    id: "r1",
    status: "completed",
    strategyName: "My EMA",
    entryTimeframe: "H1",
    pairs: ["EUR/USD"],
    testDays: 60,
    createdAt: now.toISOString(),
    tradeCount: 228,
    avgR: -0.185,
    gatePassed: false,
  });
  assert.equal(runs[1].tradeCount, null);
  assert.equal(runs[1].gatePassed, null);
});
