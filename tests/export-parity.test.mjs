import assert from "node:assert/strict";
import test from "node:test";
import { compareEntries, parsePlatformTime, parseTradeList } from "@trademind/shared/export/parity";

const H = 3_600_000;
const T0 = Date.UTC(2025, 2, 4, 9);

test("reads TradingView and MetaTrader time formats as UTC", () => {
  assert.equal(parsePlatformTime("2025-03-04 09:00"), T0);
  assert.equal(parsePlatformTime("2025.03.04 09:00:00"), T0);
  assert.equal(parsePlatformTime("2025-03-04T10:00:00+01:00"), T0);
  assert.equal(parsePlatformTime("hello"), null);
});

test("TradingView list of trades: only entries are kept", () => {
  const csv = `Trade #,Type,Signal,Date/Time,Price USD\n1,Exit long,Close,2025-03-04 15:00,1.1\n1,Entry long,Long,2025-03-04 10:00,1.09\n2,Exit short,x,2025-03-05 12:00,1.1\n2,"Entry short",Short,2025-03-05 08:00,1.1`;
  const out = parseTradeList(csv);
  assert.equal(out.problem, null);
  assert.deepEqual(out.entries.map((e) => e.direction), ["BUY", "SELL"]);
});

test("MetaTrader deals: Direction in", () => {
  const csv = `Time;Deal;Symbol;Type;Direction;Volume\n2025.03.04 10:00:00;2;EURUSD;buy;in;0.1\n2025.03.04 14:00:00;3;EURUSD;sell;out;0.1`;
  assert.equal(parseTradeList(csv).entries.length, 1);
});

test("unreadable input says why", () => {
  assert.match(parseTradeList("nonsense").problem, /Nothing to read/);
  assert.match(parseTradeList("a,b\n1,2").problem, /Date\/Time/);
  assert.match(parseTradeList("Date/Time,Type\n2025-03-04 10:00,Exit long").problem, /entries/);
});

test("finds the time-zone shift and counts matches", () => {
  const tester = [0, 5, 9, 20, 30].map((h) => T0 + h * H);
  const platform = tester.map((ms) => ms + 2 * H); // chart shown at UTC+2
  const out = compareEntries(tester, platform, H);
  assert.equal(out.offsetHours, 2);
  assert.equal(out.exact, 5);
  assert.equal(out.verdict, "close");
});

test("near misses and extras are reported, and unrelated lists are different", () => {
  const tester = [0, 10, 20, 30].map((h) => T0 + h * H);
  const platform = [0, 11, 20, 45].map((h) => T0 + h * H);
  const out = compareEntries(tester, platform, H);
  assert.equal(out.exact, 2);
  assert.equal(out.withinOneCandle, 1);
  assert.equal(out.onlyPlatformCount, 1);
  const far = compareEntries(tester, [3, 14, 25, 41].map((h) => T0 + h * H + 17 * 60_000), H);
  assert.equal(far.verdict === "close", false);
  assert.equal(compareEntries([], platform, H), null);
});

test("newer TradingView headers (Date and time) are read", () => {
  const out = parseTradeList("Trade #,Type,Date and time,Price\n1,Entry long,2025-03-04 10:00,1.1");
  assert.equal(out.entries.length, 1);
});

test("no tester trades inside the platform's period gives verdict none", () => {
  assert.equal(compareEntries([T0], [T0 + 500 * H], H).verdict, "none");
});
