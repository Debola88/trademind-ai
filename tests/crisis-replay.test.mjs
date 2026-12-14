import assert from "node:assert/strict";
import test from "node:test";
import { crisisReplay } from "../packages/shared/src/backtest/crisis-replay.mjs";

const at = (iso) => Date.parse(`${iso}T12:00:00Z`);
const trade = (iso, r) => ({ entryMs: at(iso) - 3_600_000, exitMs: at(iso), r });
const row = (result, id) => result.rows.find((item) => item.id === id);

test("nothing in, nothing out", () => {
  assert.deepEqual(crisisReplay([]), { spanned: false, rows: [] });
});

test("a period the test never reached is 'not covered', not 'fine'", () => {
  const out = crisisReplay([trade("2025-06-01", 1), trade("2025-09-01", -1)]);
  assert.equal(row(out, "covid-2020").verdict, "not_covered");
  assert.equal(row(out, "covid-2020").totalR, null);
});

test("trades inside a covered period are summed, with the worst drop from a peak", () => {
  const trades = [trade("2019-01-01", 1), trade("2020-03-02", 2), trade("2020-03-10", -1), trade("2020-03-12", -2), trade("2020-04-01", 1), trade("2021-01-01", 1)];
  const covid = row(crisisReplay(trades), "covid-2020");
  assert.equal(covid.status, "covered");
  assert.equal(covid.trades, 4);
  assert.equal(covid.totalR, 0);
  assert.equal(covid.worstDropR, -3); // from +2 down to -1
  assert.equal(covid.verdict, "held_up");
});

test("a covered period with a net loss over several trades 'struggled'", () => {
  const trades = [trade("2019-01-01", 1), trade("2022-07-01", -1), trade("2022-08-01", -1), trade("2022-09-01", 0.5), trade("2023-01-01", 1)];
  assert.equal(row(crisisReplay(trades), "rates-2022").verdict, "struggled");
});

test("a covered period without trades says so", () => {
  const trades = [trade("2018-01-01", 1), trade("2025-01-01", 1)];
  const r = row(crisisReplay(trades), "banks-2023");
  assert.equal(r.verdict, "no_trades");
  assert.equal(r.trades, 0);
});

test("a period the test only partly spans is marked partly", () => {
  const trades = [trade("2020-03-20", 1), trade("2020-12-01", 1)];
  assert.equal(row(crisisReplay(trades), "covid-2020").status, "partly");
});
