import assert from "node:assert/strict";
import test from "node:test";
import {
  cacheSince,
  cachedForTester,
  clearTesterCache,
  TESTER_CACHE_MAX_ENTRIES,
  TESTER_CACHE_TTL_MS,
} from "../apps/api/src/lib/market-data/tester-cache.ts";
import { assessMarketDataFreshness } from "../packages/shared/src/market-data-freshness.mjs";

const DAY = 86_400_000;

test("repeat downloads of the same market share one database read, and a different market or timeframe does not", async () => {
  clearTesterCache();
  let reads = 0;
  const load = (value) => async () => { reads += 1; return value; };
  const a = await cachedForTester("EUR/USD|1h|all", load("one"));
  const b = await cachedForTester("EUR/USD|1h|all", load("two"));
  assert.equal(a, "one");
  assert.equal(b, "one");
  assert.equal(reads, 1);
  assert.equal(await cachedForTester("EUR/USD|1day|all", load("daily")), "daily");
  assert.equal(await cachedForTester("GBP/USD|1h|all", load("gbp")), "gbp");
  assert.equal(reads, 3);
});

test("two requests at the same moment share one read, and a failed read is not kept", async () => {
  clearTesterCache();
  let reads = 0;
  const slow = async () => { reads += 1; await new Promise((resolve) => setTimeout(resolve, 10)); return [1, 2, 3]; };
  const [x, y] = await Promise.all([cachedForTester("k|1h|all", slow), cachedForTester("k|1h|all", slow)]);
  assert.deepEqual(x, y);
  assert.equal(reads, 1);

  let tries = 0;
  const flaky = async () => { tries += 1; if (tries === 1) throw new Error("database busy"); return "ok"; };
  await assert.rejects(cachedForTester("flaky|1h|all", flaky), /database busy/);
  assert.equal(await cachedForTester("flaky|1h|all", flaky), "ok", "the next request reads again");
});

test("an entry is reused for ten minutes and read afresh after that", async () => {
  clearTesterCache();
  let reads = 0;
  const load = async () => { reads += 1; return reads; };
  const start = 1_000_000;
  assert.equal(await cachedForTester("t|1h|all", load, start), 1);
  assert.equal(await cachedForTester("t|1h|all", load, start + TESTER_CACHE_TTL_MS - 1), 1);
  assert.equal(await cachedForTester("t|1h|all", load, start + TESTER_CACHE_TTL_MS + 1), 2);
});

test("the cache holds a bounded number of markets, dropping the least recently used", async () => {
  clearTesterCache();
  let reads = 0;
  const load = async () => { reads += 1; return reads; };
  for (let i = 0; i < TESTER_CACHE_MAX_ENTRIES + 4; i += 1) await cachedForTester(`m${i}|1h|all`, load);
  const before = reads;
  await cachedForTester(`m${TESTER_CACHE_MAX_ENTRIES + 3}|1h|all`, load);
  assert.equal(reads, before, "the newest is still cached");
  await cachedForTester("m0|1h|all", load);
  assert.equal(reads, before + 1, "the oldest was dropped");
});

test("the history start is rounded UP to a whole day, so a plan never gets more history than it allows", () => {
  const now = Date.parse("2026-12-17T13:45:00Z");
  for (const days of [30, 365, 3650]) {
    const allowed = now - days * DAY;
    const used = cacheSince(allowed);
    assert.ok(used >= allowed, `${days} days`);
    assert.ok(used - allowed < DAY, "and loses less than a day");
    assert.equal(used % DAY, 0);
  }
  assert.equal(cacheSince(undefined), undefined);
  assert.equal(cacheSince(Number.NEGATIVE_INFINITY), undefined, "daily candles stay unlimited");
  // Requests a few minutes apart land on the same cache key.
  assert.equal(cacheSince(now - 365 * DAY), cacheSince(now + 5 * 60_000 - 365 * DAY));
});

test("the freshness result is the same whether it reads 500 candles or the newest 5", () => {
  const hour = 3_600_000;
  const nowMs = Date.parse("2026-12-17T13:20:00Z");
  const candles = Array.from({ length: 500 }, (_, i) => {
    const time = new Date(Math.floor(nowMs / hour) * hour - (499 - i) * hour).toISOString();
    return { time, open: 1, high: 1, low: 1, close: 1 };
  });
  const fetchedAt = new Date(nowMs - 5 * 60_000).toISOString();
  const full = assessMarketDataFreshness({ timeframe: "1h", candles, fetchedAt, nowMs });
  const few = assessMarketDataFreshness({ timeframe: "1h", candles: candles.slice(-5), fetchedAt, nowMs });
  assert.deepEqual(few, full);
});
