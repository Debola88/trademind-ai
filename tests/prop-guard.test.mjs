import assert from "node:assert/strict";
import test from "node:test";
import { challengeState, guardDecision, normalizeChallengeSetup } from "../packages/shared/src/prop/guard.mjs";
import { propRuleset } from "../packages/shared/src/prop/rulesets.mjs";
import { PLAN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONDAY = Date.UTC(2026, 0, 5);
const setup = normalizeChallengeSetup({ ruleset: propRuleset("ftmo-2step"), riskPct: 1, phaseIndex: 0, startedAt: new Date(MONDAY).toISOString() });
const at = (day, hour) => MONDAY + day * DAY + hour * HOUR;
const decide = (trades, { now = at(2, 20), openTrades = 0, phaseSetup = setup } = {}) => {
  const state = challengeState({ setup: phaseSetup, trades, openTrades, nowMs: now });
  return { state, decision: guardDecision(state, { newRiskPct: phaseSetup.riskPct }) };
};

test("a challenge setup is checked and cleaned", () => {
  assert.equal(setup.bufferPct, 80);
  assert.equal(setup.phaseIndex, 0);
  assert.equal(normalizeChallengeSetup({ ruleset: propRuleset("ftmo-2step"), riskPct: 9, startedAt: new Date().toISOString() }), null);
  assert.equal(normalizeChallengeSetup({ ruleset: propRuleset("ftmo-2step"), riskPct: 1, startedAt: "soon" }), null);
  assert.equal(normalizeChallengeSetup({ ruleset: { phases: [] }, riskPct: 1, startedAt: new Date().toISOString() }), null);
  assert.equal(normalizeChallengeSetup({ ruleset: propRuleset("ftmo-2step"), riskPct: 1, phaseIndex: 5, startedAt: new Date().toISOString() }).phaseIndex, 0);
});

test("trades go ahead while they fit inside 80% of today's loss limit", () => {
  // FTMO: 5% daily limit, so the guard allows losses up to 4% today.
  const trades = [{ closedMs: at(2, 9), r: -1.5 }, { closedMs: at(2, 11), r: -1.5 }];
  const { state, decision } = decide(trades);
  assert.equal(state.lossTodayPct, 3);
  assert.equal(state.dailyRoomPct, 1);
  assert.deepEqual(decision, { action: "allow" });
  // The same day with one trade still open: its risk counts, so the next trade is skipped.
  const busy = decide(trades, { openTrades: 1 });
  assert.equal(busy.decision.action, "skip");
  assert.match(busy.decision.reason, /daily limit/);
  // Tomorrow the room is back.
  assert.deepEqual(decide(trades, { now: at(3, 9) }).decision, { action: "allow" });
});

test("a firm's day starts at 22:00 UTC: a loss at 23:00 counts toward the next day", () => {
  const trades = [{ closedMs: at(1, 23), r: -3.5 }];
  assert.equal(decide(trades, { now: at(2, 8) }).state.lossTodayPct, 3.5);
  assert.equal(decide(trades, { now: at(1, 21) }).state.lossTodayPct, 0);
});

test("pauses near the max loss, before the firm's limit", () => {
  // Static 10% max loss: the guard floor is at -8%.
  const trades = [{ closedMs: at(0, 10), r: -3 }, { closedMs: at(1, 10), r: -3 }, { closedMs: at(2, 10), r: -1 }];
  assert.deepEqual(decide(trades).decision, { action: "allow" }); // -7%: 1% of room left
  const { state, decision } = decide([...trades, { closedMs: at(2, 12), r: -0.5 }]);
  assert.ok(Math.abs(state.maxLossRoomPct - 0.5) < 1e-9);
  assert.equal(decision.action, "pause");
  assert.equal(decision.kind, "max_loss");
});

test("pauses once the target is reached, and says how many trading days are still needed", () => {
  const trades = [{ closedMs: at(0, 10), r: 5 }, { closedMs: at(1, 10), r: 5 }];
  const { state, decision } = decide(trades);
  assert.equal(state.targetReached, true);
  assert.equal(decision.action, "pause");
  assert.equal(decision.kind, "target");
  assert.match(decision.reason, /2 more trading days/);
});

test("a breach already in the closed trades pauses at once", () => {
  const { state, decision } = decide([{ closedMs: at(2, 10), r: -5 }]);
  assert.equal(state.breached, true);
  assert.equal(decision.kind, "breached");
});

test("only trades since the challenge (or the phase) started count", () => {
  const phaseTwo = { ...setup, phaseIndex: 1, startedAt: new Date(at(2, 0)).toISOString() };
  const trades = [{ closedMs: at(0, 10), r: 9 }, { closedMs: at(2, 10), r: 1 }];
  const { state } = decide(trades, { phaseSetup: phaseTwo });
  assert.equal(state.phaseName, "Verification");
  assert.equal(state.profitPct, 1);
  assert.equal(state.trades, 1);
});

test("the trailing max loss follows the best end-of-day balance", () => {
  const trailing = normalizeChallengeSetup({ ruleset: propRuleset("ftmo-1step"), riskPct: 1, startedAt: new Date(MONDAY).toISOString() });
  // +6% on day 0 moves the floor from -10% to -4%; the guard acts 2% above it (at -2%).
  const trades = [{ closedMs: at(0, 10), r: 6 }, ...Array.from({ length: 7 }, (_, day) => ({ closedMs: at(day + 1, 10), r: -1 }))];
  const before = decide(trades, { now: at(8, 9), phaseSetup: trailing }); // -1% overall: exactly 1% of room
  assert.equal(before.state.floorPct, -4);
  assert.deepEqual(before.decision, { action: "allow" });
  const after = decide([...trades, { closedMs: at(8, 10), r: -0.5 }], { now: at(9, 9), phaseSetup: trailing });
  assert.equal(after.decision.action, "pause");
  assert.equal(after.decision.kind, "max_loss");
  // With FTMO 2-Step's static max loss the same trades are far from the limit.
  assert.deepEqual(decide([...trades, { closedMs: at(8, 10), r: -0.5 }], { now: at(9, 9) }).decision, { action: "allow" });
});

test("Pro includes every prop firm and Telegram; Free gets the basic odds only", () => {
  assert.equal(PLAN_LIMITS.free.propChallenge, "basic");
  assert.equal(PLAN_LIMITS.free.telegramAlerts, false);
  assert.equal(PLAN_LIMITS.pro.propChallenge, "full");
  assert.equal(PLAN_LIMITS.pro.telegramAlerts, true);
});

test("a trailing max loss crossed in the middle of a day counts, even if the day recovers", () => {
  const trailing = normalizeChallengeSetup({ ruleset: propRuleset("ftmo-1step"), riskPct: 1, startedAt: new Date(MONDAY).toISOString() });
  // Day 0: +8% moves the floor to -2%. Days 1-3: -2.5% each (under the 3% daily limit) leave +0.5%.
  // Day 4: a -2.5% loss touches the -2% floor mid-day; a +3% winner later that day hides it at the close.
  const trades = [
    { closedMs: at(0, 10), r: 8 },
    { closedMs: at(1, 10), r: -2.5 },
    { closedMs: at(2, 10), r: -2.5 },
    { closedMs: at(3, 10), r: -2.5 },
    { closedMs: at(4, 9), r: -2.5 }, // balance 98: on the -2 floor
    { closedMs: at(4, 12), r: 3 },
  ];
  const { state } = decide(trades, { now: at(4, 20), phaseSetup: trailing });
  assert.equal(state.floorPct, -2);
  assert.equal(state.breached, true);
});
