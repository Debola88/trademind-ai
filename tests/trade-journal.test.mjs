import assert from "node:assert/strict";
import test from "node:test";
import { journalInsights, LESSON_MAX, validateReview } from "../packages/shared/src/journal/journal.mjs";
import { PLAN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";

test("reviews are checked and cleaned", () => {
  assert.deepEqual(validateReview({ followedPlan: "no", moods: ["fomo", "fomo"], tags: ["moved-stop"], lesson: "  Wait for the close.  " }), {
    ok: true,
    value: { followedPlan: "no", moods: ["fomo"], tags: ["moved-stop"], lesson: "Wait for the close." },
  });
  assert.deepEqual(validateReview({}), { ok: true, value: { followedPlan: null, moods: [], tags: [], lesson: "" } });
  assert.equal(validateReview({ followedPlan: "maybe" }).ok, false);
  assert.equal(validateReview({ moods: ["happy"] }).ok, false);
  assert.equal(validateReview({ tags: "moved-stop" }).ok, false);
  assert.equal(validateReview({ lesson: "x".repeat(LESSON_MAX + 1) }).ok, false);
  assert.equal(validateReview(null).ok, false);
});

const trade = (r, review) => ({ r, pnl: r * 100, review });
const reviewed = (followedPlan, extra = {}) => ({ followedPlan, moods: [], tags: [], ...extra });

test("breaking your rules shows up when it costs you", () => {
  const trades = [
    ...Array.from({ length: 8 }, (_, index) => trade(index % 3 === 0 ? -1 : 1.2, reviewed("yes"))),
    ...Array.from({ length: 6 }, (_, index) => trade(index === 0 ? 0.5 : -1, reviewed("no", { moods: ["fomo"], tags: ["moved-stop"] }))),
    trade(2, null), // not reviewed: ignored
  ];
  const result = journalInsights(trades);
  assert.equal(result.reviewed, 14);
  assert.equal(result.closed, 15);
  const broke = result.insights.find((insight) => insight.id === "plan:no");
  assert.ok(broke, result.insights.map((insight) => insight.id).join(", "));
  assert.equal(broke.tone, "warn");
  assert.match(broke.title, /When you break your rules: your trades do worse/);
  assert.match(broke.detail, /over 6 reviewed trades/);
  // The same trades are not described twice: not as "followed my rules" (the mirror image), nor as FOMO.
  assert.ok(!result.insights.some((insight) => insight.id === "plan:yes" || insight.id === "mood:fomo" || insight.id === "tag:moved-stop"), result.insights.map((insight) => insight.id).join(", "));
  assert.ok(result.insights.some((insight) => insight.id === "common-mistake" && /moved my stop/.test(insight.title)));
});

test("small or similar groups say nothing", () => {
  // Only 4 rule-breaking trades: below the minimum.
  const few = [...Array.from({ length: 8 }, () => trade(0.5, reviewed("yes"))), ...Array.from({ length: 4 }, () => trade(-1, reviewed("no")))];
  assert.ok(!journalInsights(few).insights.some((insight) => insight.id === "plan:no"));
  // Same results either way: no difference worth reporting.
  const same = [...Array.from({ length: 6 }, () => trade(0.3, reviewed("yes"))), ...Array.from({ length: 6 }, () => trade(0.3, reviewed("no")))];
  assert.deepEqual(journalInsights(same).insights, []);
  // Trades without a known R still count as reviewed, but not toward R comparisons.
  const noR = Array.from({ length: 12 }, (_, index) => trade(null, reviewed(index % 2 ? "yes" : "no")));
  assert.equal(journalInsights(noR).reviewed, 12);
  assert.deepEqual(journalInsights(noR).insights, []);
});

test("Free sees the first insight, Pro all of them", () => {
  assert.equal(PLAN_LIMITS.free.journalInsights, 1);
  assert.equal(PLAN_LIMITS.pro.journalInsights, null);
});

test("the most common mistake is not repeated when it already has its own insight", () => {
  // Moved-stop trades (6) lose; everything else wins. Rules split differently, so the tag gets its own insight.
  const trades = [
    ...Array.from({ length: 6 }, () => trade(-1, reviewed("yes", { tags: ["moved-stop"] }))),
    ...Array.from({ length: 4 }, () => trade(1, reviewed("yes"))),
    ...Array.from({ length: 6 }, () => trade(1, reviewed("no"))),
  ];
  const ids = journalInsights(trades).insights.map((insight) => insight.id);
  assert.ok(ids.includes("tag:moved-stop"), ids.join(", "));
  assert.ok(!ids.includes("common-mistake"), ids.join(", "));
});

test("warnings come first even when a good-news insight is bigger, and counts match the average", () => {
  // Calm trades (12) do much better; FOMO trades (5) do a little worse. Rule answers are left out.
  const trades = [
    ...Array.from({ length: 12 }, () => trade(2, reviewed(null, { moods: ["calm"] }))),
    ...Array.from({ length: 5 }, () => trade(-1, reviewed(null, { moods: ["fomo"] }))),
    ...Array.from({ length: 6 }, () => trade(0.2, reviewed(null))),
    // Reviewed FOMO trades with no known R: they must not be counted in "over N trades".
    trade(null, reviewed(null, { moods: ["fomo"] })),
  ];
  const insights = journalInsights(trades).insights;
  assert.equal(insights[0].tone, "warn", insights.map((insight) => insight.id).join(", "));
  const fomo = insights.find((insight) => insight.id === "mood:fomo");
  assert.match(fomo.detail, /over 5 reviewed trades/);
});
