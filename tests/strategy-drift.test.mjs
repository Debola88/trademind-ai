import assert from "node:assert/strict";
import test from "node:test";
import { driftReason, liveDrift } from "../packages/shared/src/strategy-runner/drift.mjs";
import { pauseDriftedStrategies } from "../apps/api/src/lib/strategy-runner/drift-check.ts";

const tested = { avgR: 0.3, stdR: 1.2 };

test("drift needs a test and enough live trades before it can pause anything", () => {
  assert.equal(liveDrift({ avgR: null, stdR: null }, Array(30).fill(-1)).status, "untested");
  assert.equal(liveDrift(tested, Array(9).fill(-1)).status, "too-few-trades");
});

test("ordinary losing runs are not drift; a far-worse run is", () => {
  // 12 trades, 5 wins of +2R and 7 losses of −1R: +3R against +3.6R expected.
  assert.equal(liveDrift(tested, [...Array(5).fill(2), ...Array(7).fill(-1)]).status, "ok");
  // 8 straight losses after 4 winners is unlucky, still within 3 standard deviations.
  assert.equal(liveDrift(tested, [2, 2, 2, 2, ...Array(8).fill(-1)]).status, "ok");
  // 15 straight losses: −15R against +4.5R expected, z ≈ −4.2.
  const drifted = liveDrift(tested, Array(15).fill(-1));
  assert.equal(drifted.status, "drifted");
  assert.ok(drifted.z < -4 && drifted.z > -4.5);
  assert.match(driftReason(drifted), /last 15 live trades made −15\.0R; the test of these rules suggested about \+4\.5R/);
});

test("the check pauses only drifted strategies, records why, and tells the owner", async () => {
  const queries = [];
  const sent = [];
  const db = {
    async query(sql, params = []) {
      queries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      if (sql.includes("FROM strategy_deployments AS d")) {
        return {
          rows: [
            { id: "d1", user_id: "u1", name: "Gold breakout", avg_r: "0.3", std_r: "1.2", live_r: Array(15).fill("-1") },
            { id: "d2", user_id: "u1", name: "Pullback", avg_r: "0.3", std_r: "1.2", live_r: ["1", "-1", "2"] },
          ],
        };
      }
      if (sql.startsWith("UPDATE strategy_deployments")) return { rowCount: 1, rows: [] };
      return { rows: [], rowCount: 1 };
    },
  };
  const result = await pauseDriftedStrategies(db, { notify: async (userId, input) => sent.push({ userId, input }) });
  assert.deepEqual(result, { checked: 2, paused: 1, warned: 0 });
  const update = queries.find((query) => query.sql.startsWith("UPDATE strategy_deployments"));
  assert.equal(update.params[0], "d1");
  assert.ok(queries.some((query) => query.sql.includes("'auto_paused'") && query.params[0] === "d1"));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].input.email.template, "strategy-paused");
  assert.equal(sent[0].input.title, "Gold breakout was paused");
});

test("a strategy running below its test (but not paused) gets one heads-up", async () => {
  const sent = [];
  // 12 trades at -0.5R against a test average of +0.3R (spread 1.2).
  const liveR = Array(12).fill("-0.5");
  const db = {
    async query(sql) {
      if (sql.includes("FROM strategy_deployments AS d")) {
        return { rows: [{ id: "d3", user_id: "u1", name: "Range fade", avg_r: "0.3", std_r: "1.2", live_r: liveR }] };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  const result = await pauseDriftedStrategies(db, { notify: async (userId, input) => sent.push({ userId, input }) });
  // z = (12 x -0.5 - 12 x 0.3) / (sqrt(12) x 1.2) = -9.6 / 4.16 = -2.31: watch, not drifted.
  assert.deepEqual(result, { checked: 1, paused: 0, warned: 1 });
  assert.equal(sent[0].input.title, "Range fade needs a look");
  assert.equal(sent[0].input.dedupeKey, "health-watch:d3:1");
  assert.equal(sent[0].input.email, undefined);
});
