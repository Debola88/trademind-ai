import assert from "node:assert/strict";
import test from "node:test";
import { decideStatus, forexClosed, overallState } from "../apps/api/src/lib/status.ts";
import { activationFunnel, onboardingProgress } from "../apps/api/src/lib/onboarding.ts";

const at = (iso) => new Date(iso);
const healthy = (now) => ({
  now,
  latestHourly: new Date(now.getTime() - 30 * 60_000),
  lastOk: { "run-strategies": new Date(now.getTime() - 10 * 60_000), "reconcile-orders": new Date(now.getTime() - 10 * 60_000) },
  recent: { "run-strategies": { runs: 5, failed: 0 } },
  emailBacklogOld: 0,
  email24: { sent: 20, failed: 0 },
  brokerPaused: false,
});
const state = (components, id) => components.find((component) => component.id === id).state;

test("the forex weekend is closed, weekdays are open", () => {
  assert.equal(forexClosed(at("2026-12-09T12:00:00Z")), false); // Wednesday
  assert.equal(forexClosed(at("2026-12-11T20:00:00Z")), false); // Friday before the close
  assert.equal(forexClosed(at("2026-12-11T22:30:00Z")), true); // Friday after the close
  assert.equal(forexClosed(at("2026-12-12T12:00:00Z")), true); // Saturday
  assert.equal(forexClosed(at("2026-12-13T21:00:00Z")), true); // Sunday before the open
  assert.equal(forexClosed(at("2026-12-13T23:30:00Z")), false); // Sunday after the open
});

test("everything fresh reads as working", () => {
  const components = decideStatus(healthy(at("2026-12-09T12:00:00Z")));
  assert.ok(components.every((component) => component.state === "operational"));
  assert.equal(overallState(components), "operational");
});

test("stale prices are late, then down, but never alarm over the weekend", () => {
  const now = at("2026-12-09T12:00:00Z");
  assert.equal(state(decideStatus({ ...healthy(now), latestHourly: new Date(now.getTime() - 5 * 3_600_000) }), "market-data"), "degraded");
  assert.equal(state(decideStatus({ ...healthy(now), latestHourly: new Date(now.getTime() - 12 * 3_600_000) }), "market-data"), "down");
  const saturday = at("2026-12-12T12:00:00Z");
  const weekend = decideStatus({ ...healthy(saturday), latestHourly: at("2026-12-11T21:00:00Z") });
  assert.equal(state(weekend, "market-data"), "closed");
  assert.equal(overallState(weekend), "operational");
});

test("a stalled strategy runner, a global pause and failing email are reported", () => {
  const now = at("2026-12-09T12:00:00Z");
  const stalled = decideStatus({ ...healthy(now), lastOk: { "reconcile-orders": now } });
  assert.equal(state(stalled, "strategies"), "down");
  assert.equal(overallState(stalled), "down");
  assert.equal(state(decideStatus({ ...healthy(now), brokerPaused: true }), "broker"), "paused");
  assert.equal(state(decideStatus({ ...healthy(now), email24: { sent: 1, failed: 9 } }), "email"), "degraded");
  assert.equal(state(decideStatus({ ...healthy(now), email24: { sent: 0, failed: 1 } }), "email"), "operational");
  assert.equal(state(decideStatus({ ...healthy(now), emailBacklogOld: 4 }), "email"), "degraded");
});

test("status notes never leak internal detail", () => {
  const now = at("2026-12-09T12:00:00Z");
  const worst = decideStatus({ ...healthy(now), latestHourly: null, lastOk: {}, emailBacklogOld: 50, email24: { sent: 0, failed: 50 } });
  for (const component of worst) assert.doesNotMatch(component.note, /\d{2,}|error|exception|sql/i, component.id);
});

test("onboarding progress and the activation funnel read straight from the database", async () => {
  const progress = { username: true, strategy: true, tested: false, running: false, practiceBroker: false, twoStep: true };
  assert.deepEqual(await onboardingProgress("u1", { async query() { return { rows: [progress] }; } }), progress);
  assert.equal((await onboardingProgress("missing", { async query() { return { rows: [] }; } })).username, false);
  const funnel = await activationFunnel(30, { async query(_text, params) { assert.deepEqual(params, [30]); return { rows: [{ signed_up: 10, confirmed: 8, username: 5, strategy: 6, tested: 4, running: 2, broker: 1, paying: 1 }] }; } });
  assert.deepEqual(funnel.steps.map((step) => step.count), [10, 8, 6, 4, 2, 1, 1]);
  assert.equal(funnel.username, 5);
});
