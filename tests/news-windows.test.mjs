import assert from "node:assert/strict";
import test from "node:test";
import { newsBlackout, releaseInstants, describeNewsFilter } from "../packages/shared/src/strategy-dsl/news-windows.mjs";
import { validateStrategy } from "../packages/shared/src/strategy-dsl/schema.mjs";
import { STRATEGY_PRESETS } from "../packages/shared/src/strategy-dsl/presets.mjs";

const at = (iso) => Date.parse(iso);
const day = (iso) => at(`${iso}T00:00:00Z`);

test("US morning release is 13:30 UTC in summer and 14:30 UTC in winter (daylight saving)", () => {
  assert.equal(releaseInstants(["us_morning"], day("2026-07-15"))[0], at("2026-07-15T12:30:00Z"));
  assert.equal(releaseInstants(["us_morning"], day("2026-12-15"))[0], at("2026-12-15T13:30:00Z"));
});

test("the changeover weeks use the right offset (US switched 8 Mar 2026, Europe 29 Mar 2026)", () => {
  assert.equal(releaseInstants(["us_morning"], day("2026-03-06"))[0], at("2026-03-06T13:30:00Z"));
  assert.equal(releaseInstants(["us_morning"], day("2026-03-09"))[0], at("2026-03-09T12:30:00Z"));
  assert.equal(releaseInstants(["uk_morning"], day("2026-03-27"))[0], at("2026-03-27T07:00:00Z"));
  assert.equal(releaseInstants(["uk_morning"], day("2026-03-30"))[0], at("2026-03-30T06:00:00Z"));
  assert.equal(releaseInstants(["euro_morning"], day("2026-03-30"))[0], at("2026-03-30T08:00:00Z"));
});

test("weekends have no releases", () => {
  assert.deepEqual(releaseInstants(["us_morning", "uk_morning"], day("2026-12-12")), []);
  assert.deepEqual(releaseInstants(["us_morning"], day("2026-12-13")), []);
});

test("the window is inclusive and measured around the decision time", () => {
  const blocked = newsBlackout({ events: ["us_morning"], minutesBefore: 30, minutesAfter: 15 });
  assert.equal(blocked(at("2026-12-15T13:00:00Z")), true); // 30 min before
  assert.equal(blocked(at("2026-12-15T12:59:00Z")), false);
  assert.equal(blocked(at("2026-12-15T13:45:00Z")), true); // 15 min after
  assert.equal(blocked(at("2026-12-15T13:46:00Z")), false);
  assert.equal(blocked(at("2026-12-12T13:30:00Z")), false); // Saturday
});

test("the filter is checked by the schema", () => {
  const base = () => structuredClone(STRATEGY_PRESETS.find((p) => p.definition.entryTimeframe !== "D1").definition);
  const ok = base();
  ok.filters = { ...(ok.filters ?? {}), avoidNews: { events: ["us_morning"], minutesBefore: 30, minutesAfter: 30 } };
  assert.equal(validateStrategy(ok).valid ?? validateStrategy(ok).ok, true, JSON.stringify(validateStrategy(ok)));
  for (const bad of [{ events: [], minutesBefore: 5, minutesAfter: 5 }, { events: ["nope"], minutesBefore: 5, minutesAfter: 5 }, { events: ["us_morning"], minutesBefore: 500, minutesAfter: 5 }, { events: ["us_morning", "us_morning"], minutesBefore: 5, minutesAfter: 5 }]) {
    const d = base();
    d.filters = { avoidNews: bad };
    const r = validateStrategy(d);
    assert.equal(r.valid ?? r.ok, false);
  }
});

test("the description says it uses usual times, not a calendar", () => {
  assert.match(describeNewsFilter({ events: ["us_morning"], minutesBefore: 30, minutesAfter: 30 }), /not a calendar of actual events/);
});

test("the interpreter takes no entry whose decision falls in a release window, and says why", async () => {
  const { compileStrategy } = await import("../packages/shared/src/strategy-dsl/interpreter.mjs");
  const HOUR = 3_600_000;
  const start = Date.parse("2026-12-14T00:00:00Z"); // Monday; Tuesday's 08:30 New York is 13:30 UTC
  const candles = Array.from({ length: 48 }, (_, i) => ({ time: new Date(start + i * HOUR).toISOString(), open: 100, high: 100.5, low: 99.5, close: 100 }));
  const compiled = compileStrategy({
    meta: { name: "Always long" },
    entryTimeframe: "H1",
    series: { close: { type: "price", field: "close" } },
    entry: { long: { op: ">", left: "close", right: 0 } },
    stop: { type: "points", points: 5 },
    target: { type: "rr", r: 2 },
    timeStopCandles: 3,
    filters: { avoidNews: { events: ["us_morning"], minutesBefore: 60, minutesAfter: 60 } },
  });
  const prepared = compiled.prepare({ entryCandles: candles, pipSize: 1 });
  // A candle decides when it closes. The window is 12:30-14:30 UTC.
  assert.notEqual(prepared.entry(34), null); // Tue 10:00 candle, decision 11:00
  assert.notEqual(prepared.entry(35), null); // Tue 11:00 candle, decision 12:00
  assert.equal(prepared.entry(36), null);    // Tue 12:00 candle, decision 13:00
  assert.equal(prepared.entry(37), null);    // Tue 13:00 candle, decision 14:00
  assert.notEqual(prepared.entry(40), null); // Tue 16:00 candle, decision 17:00
});
