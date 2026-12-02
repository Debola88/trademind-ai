import assert from "node:assert/strict";
import test from "node:test";
import { dueSchedules, runMarketRefresh } from "../apps/web/src/lib/server/market-refresh.ts";
import { getTimeframesForSchedule } from "../apps/api/scripts/refresh-market-data.mjs";

const at = (iso) => new Date(iso);
const timeframes = (iso) => dueSchedules(at(iso)).flatMap((schedule) => getTimeframesForSchedule(schedule));

test("each 15-minute call refreshes 15-minute candles; the first call of the hour adds hourly, then 4-hour and daily on their hours", () => {
  assert.deepEqual(timeframes("2026-12-02T10:18:00Z"), ["15min"]);
  assert.deepEqual(timeframes("2026-12-02T10:03:00Z"), ["15min", "1h"]);
  assert.deepEqual(timeframes("2026-12-02T12:03:00Z"), ["15min", "1h", "4h"]);
  assert.deepEqual(timeframes("2026-12-02T00:03:00Z"), ["15min", "1h", "4h", "1day"]);
  assert.deepEqual(timeframes("2026-12-02T00:33:00Z"), ["15min"]);
});

function deps({ busy = false, fail = [] } = {}) {
  const state = { ran: [], finished: null };
  return {
    state,
    begin: async () => (busy ? null : "run-1"),
    refresh: async ({ schedule, apiUrl }) => {
      state.ran.push(schedule);
      assert.equal(apiUrl, "https://app.example");
      if (fail.includes(schedule)) throw new Error(`boom ${schedule}`);
    },
    finish: async (id, outcome) => {
      state.finished = { id, ...outcome };
    },
  };
}

test("a call while the last run is still going does nothing", async () => {
  const d = deps({ busy: true });
  assert.equal(await runMarketRefresh("https://app.example", at("2026-12-02T10:03:00Z"), d), null);
  assert.deepEqual(d.state.ran, []);
});

test("a failing timeframe is recorded and the others still run", async () => {
  const d = deps({ fail: ["3,18,33,48 * * * *"] });
  const results = await runMarketRefresh("https://app.example", at("2026-12-02T10:03:00Z"), d);
  assert.deepEqual(d.state.ran, ["3,18,33,48 * * * *", "7 * * * *"], "the hourly refresh (and forward test) still runs");
  assert.deepEqual(results.map((result) => result.ok), [false, true]);
  assert.equal(d.state.finished.status, "failed");
  assert.match(d.state.finished.error, /boom/);
});
