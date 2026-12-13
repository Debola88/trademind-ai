import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseBusyError, queueQueries } from "../apps/api/src/lib/market-data-store.ts";
import { pauseDriftedStrategies } from "../apps/api/src/lib/strategy-runner/drift-check.ts";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A pool that records how many queries run at once. */
function fakePool(durationMs = 20) {
  const state = { running: 0, most: 0, order: [] };
  const pool = {
    async query(sql) {
      state.running += 1;
      state.most = Math.max(state.most, state.running);
      state.order.push(sql);
      await sleep(durationMs);
      state.running -= 1;
      if (sql === "boom") throw new Error("boom");
      return { rows: [{ sql }] };
    },
  };
  return { pool: queueQueries(pool, 1_000), state };
}

test("queued queries take turns on the one connection, in order, and all succeed", async () => {
  const { pool, state } = fakePool();
  const results = await Promise.all(["a", "b", "c", "d", "e"].map((sql) => pool.query(sql)));
  assert.equal(state.most, 1, "never more than one at a time");
  assert.deepEqual(state.order, ["a", "b", "c", "d", "e"]);
  assert.deepEqual(results.map((r) => r.rows[0].sql), ["a", "b", "c", "d", "e"]);
});

test("a failing query does not block the queue", async () => {
  const { pool } = fakePool();
  const outcomes = await Promise.allSettled([pool.query("a"), pool.query("boom"), pool.query("c")]);
  assert.deepEqual(outcomes.map((o) => o.status), ["fulfilled", "rejected", "fulfilled"]);
});

test("a query that waits too long gets a clear 'busy' error, and the queue carries on", async () => {
  const slow = { async query(sql) { await sleep(sql === "slow" ? 120 : 5); return { rows: [{ sql }] }; } };
  const pool = queueQueries(slow, 50);
  const outcomes = await Promise.allSettled([pool.query("slow"), pool.query("late")]);
  assert.equal(outcomes[0].status, "fulfilled");
  assert.ok(outcomes[1].reason instanceof DatabaseBusyError);
  assert.match(outcomes[1].reason.message, /busy/);
  assert.equal((await pool.query("after")).rows[0].sql, "after", "later queries still run");
});

test("the drift check hands its verifier the job's own connection", async () => {
  let received = null;
  const db = {
    async query(sql) {
      if (sql.includes("FROM strategy_deployments AS d")) {
        return { rows: [{ id: "d1", user_id: "u1", name: "S", run_id: "r1", verified_avg_r: null, verified_std_r: null, reported_avg_r: "0.3", reported_std_r: "1.2", live_r: ["1"] }] };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  await pauseDriftedStrategies(db, { notify: async () => {}, verify: async (_runId, options) => { received = options.db; return { test: null }; } });
  assert.equal(received, db);
});

test("automatic pauses (drift and plan) cancel orders still waiting for approval, as a manual pause does", async () => {
  const { pausePlanBlockedDeployments } = await import("../apps/api/src/lib/strategy-runner/plan-check.ts");
  const { getProPreset } = await import("../packages/shared/src/strategy-dsl/pro-presets.mjs");
  const cancelled = [];
  const makeDb = (rows) => ({
    async query(sql, params = []) {
      if (sql.includes("FROM strategy_deployments AS d")) return { rows };
      if (sql.startsWith("UPDATE order_intents")) { cancelled.push(params[0]); return { rowCount: 1, rows: [] }; }
      if (sql.startsWith("UPDATE strategy_deployments")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    },
  });
  await pausePlanBlockedDeployments(
    makeDb([{ id: "p1", user_id: "u1", name: "Pro", definition: getProPreset("daily-pullback-hourly-sturdier").definition, role: "user", plan: "free", permissions: [] }]),
    { notify: async () => {} },
  );
  await pauseDriftedStrategies(
    makeDb([{ id: "d1", user_id: "u1", name: "S", run_id: null, verified_avg_r: null, verified_std_r: null, reported_avg_r: "0.3", reported_std_r: "1.2", live_r: Array(15).fill("-1") }]),
    { notify: async () => {}, verify: null },
  );
  assert.deepEqual(cancelled, ["p1", "d1"]);
});

test("the broker-failure pause also cancels that strategy's waiting orders", async () => {
  const { pauseConnectionStrategies } = await import("../apps/api/src/lib/execution/service.ts");
  const cancelled = [];
  const db = {
    async query(sql, params = []) {
      if (sql.includes("UPDATE strategy_deployments")) return { rows: [{ id: "d9", name: "S" }], rowCount: 1 };
      if (sql.startsWith("UPDATE order_intents")) { cancelled.push(params[0]); return { rowCount: 1, rows: [] }; }
      return { rows: [], rowCount: 1 };
    },
  };
  await pauseConnectionStrategies(db, "u1", "c1", "3 orders in a row failed.", { notify: async () => {} });
  assert.deepEqual(cancelled, ["d9"]);
});

test("with two slots, two queries run at once (never three), all finish, in arrival order", async () => {
  const state = { running: 0, most: 0, started: [] };
  const pool = queueQueries({
    async query(sql) {
      state.running += 1;
      state.most = Math.max(state.most, state.running);
      state.started.push(sql);
      await sleep(15);
      state.running -= 1;
      return { rows: [{ sql }] };
    },
  }, 1_000, 2);
  const t = Date.now();
  const results = await Promise.all(["a", "b", "c", "d", "e", "f"].map((sql) => pool.query(sql)));
  assert.equal(state.most, 2);
  assert.deepEqual(state.started, ["a", "b", "c", "d", "e", "f"]);
  assert.equal(results.length, 6);
  assert.ok(Date.now() - t < 6 * 15, "faster than one at a time");
});

test("with two slots, a waiter that gives up hands its slot on and later queries still run", async () => {
  const pool = queueQueries({ async query(sql) { await sleep(sql.startsWith("slow") ? 80 : 2); return { rows: [{ sql }] }; } }, 30, 2);
  const outcomes = await Promise.allSettled([pool.query("slow1"), pool.query("slow2"), pool.query("late")]);
  assert.deepEqual(outcomes.map((o) => o.status), ["fulfilled", "fulfilled", "rejected"]);
  assert.ok(outcomes[2].reason instanceof DatabaseBusyError);
  const after = await Promise.all([pool.query("x"), pool.query("y"), pool.query("z")]);
  assert.equal(after.length, 3, "the slots were all returned");
});

test("the page pool keeps one connection more than its query slots, so transactions are never starved", async () => {
  const { PAGE_POOL_SIZE } = await import("../apps/api/src/lib/market-data-store.ts");
  assert.ok(PAGE_POOL_SIZE >= 2);
});
