import assert from "node:assert/strict";
import test from "node:test";
import { trialMessage, trialStage } from "../apps/api/src/lib/mail/trial-reminders.ts";
import { assertStrategyOpen, lockedStrategyIds, planLockMessage } from "../apps/api/src/lib/tester-store.ts";

const DAY = 24 * 60 * 60 * 1000;
const end = new Date("2026-12-10T12:00:00Z");
const at = (days) => new Date(end.getTime() + days * DAY);

test("trial reminder stages follow the end date", () => {
  assert.equal(trialStage(end, at(-5)), null, "too early");
  assert.equal(trialStage(end, at(-3)), "left3");
  assert.equal(trialStage(end, at(-2)), "left3");
  assert.equal(trialStage(end, at(-0.5)), "left1");
  assert.equal(trialStage(end, at(0.5)), "ended");
  assert.equal(trialStage(end, at(2.9)), "ended");
  assert.equal(trialStage(end, at(3)), "after3");
  assert.equal(trialStage(end, at(20)), "after3");
  assert.equal(trialStage(end, at(21)), "after21");
  assert.equal(trialStage(end, at(40)), null, "no more reminders");
});

test("reminders say what is locked, and only what is true", () => {
  const locked = trialMessage("left3", 6, 14, 2);
  assert.match(locked.intro, /6 strategies and run 14 tests/);
  assert.match(locked.detail, /2 stay open and 4 are locked/);
  assert.match(locked.detail, /kept/);
  const none = trialMessage("ended", 1, 0, 2);
  assert.doesNotMatch(none.detail, /locked until/, "nothing is locked for one strategy");
  assert.match(trialMessage("after3", 5, 3, 2).headline, /3 strategies are still locked/);
  assert.match(trialMessage("after3", 3, 1, 2).headline, /1 strategy is still locked/);
});

function fakeDb(ids) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: ids.slice(params[1]).map((id) => ({ id })) };
    },
  };
}

test("strategies beyond the plan's allowance are locked; no limit locks nothing", async () => {
  const db = fakeDb(["newest", "second", "older", "oldest"]);
  const locked = await lockedStrategyIds("u1", 2, db);
  assert.deepEqual([...locked], ["older", "oldest"]);
  assert.match(db.calls[0].sql, /ORDER BY updated_at DESC/, "the most recently edited stay open");
  assert.equal((await lockedStrategyIds("u1", null, db)).size, 0);
  assert.equal(db.calls.length, 1, "no query without a limit");
});

test("starting, resuming or publishing a locked strategy is refused with the plan message", async () => {
  const db = fakeDb(["a", "b", "c"]);
  await assert.rejects(assertStrategyOpen("u1", "c", 2, db), (error) => error.message === planLockMessage(2) && error.status === 403);
  await assertStrategyOpen("u1", "a", 2, db);
  await assertStrategyOpen("u1", "c", null, db);
  await assertStrategyOpen("u1", "c", undefined, db);
});
