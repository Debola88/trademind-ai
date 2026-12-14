import assert from "node:assert/strict";
import test from "node:test";
import { PROBATION_MAX_RISK_PERCENT, graduationStatus, probationRefusal } from "../packages/shared/src/strategy-runner/graduation.mjs";

const backtest = { avgR: 0.2, stdR: 1, ciLowR: 0.05 };
const goodTrades = (n) => Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : -0.6)); // average +0.2R

test("untested rules have not graduated and live is limited to a small size", () => {
  const status = graduationStatus({ backtest: null, forwardR: [] });
  assert.equal(status.graduated, false);
  assert.equal(status.steps.find((step) => step.id === "tested").done, false);
  assert.equal(status.maxRiskPercent, PROBATION_MAX_RISK_PERCENT);
});

test("tested but with too few forward trades is not graduated", () => {
  const status = graduationStatus({ backtest, forwardR: goodTrades(12) });
  assert.equal(status.graduated, false);
  assert.equal(status.steps.find((step) => step.id === "forward").done, false);
  assert.match(status.steps.find((step) => step.id === "forward").label, /12 of 30/);
});

test("30 forward trades that behave like the test graduate, and lift the size limit", () => {
  const status = graduationStatus({ backtest, forwardR: goodTrades(30) });
  assert.equal(status.graduated, true);
  assert.equal(status.maxRiskPercent, null);
  assert.equal(probationRefusal(5, status), null);
});

test("30 forward trades far below the test do not graduate", () => {
  const status = graduationStatus({ backtest, forwardR: Array.from({ length: 30 }, () => -1) });
  assert.equal(status.graduated, false);
  assert.equal(status.steps.find((step) => step.id === "forward").done, true);
  assert.equal(status.steps.find((step) => step.id === "onTrack").done, false);
});

test("until graduating, risk above the ceiling is refused with a plain reason, at or below is fine", () => {
  const status = graduationStatus({ backtest, forwardR: goodTrades(5) });
  assert.match(probationRefusal(1, status), /limited to 0\.25% risk per trade/);
  assert.equal(probationRefusal(PROBATION_MAX_RISK_PERCENT, status), null);
  assert.equal(probationRefusal(0.1, status), null);
});
