import assert from "node:assert/strict";
import test from "node:test";
import { overrideWarnings } from "@trademind/shared/journal/override";

const t = (r, plan, strategy = "S") => ({ r, fromStrategy: strategy !== null, review: plan ? { followedPlan: plan } : null });
const many = (n, r, plan, strategy) => Array.from({ length: n }, () => t(r, plan, strategy));

test("no warning without enough evidence", () => {
  const w = overrideWarnings([...many(4, -1, "no"), ...many(10, 0.5, "yes")]);
  assert.equal(w.reject, null);
  assert.equal(w.manual, null);
});

test("breaking rules that cost R warns on reject and on a manual trade", () => {
  const w = overrideWarnings([...many(6, -0.5, "no"), ...many(6, 0.4, "yes")]);
  assert.match(w.reject.detail, /−0\.50R over 6 trades, against \+0\.40R over 6/);
  assert.match(w.reject.detail, /no result to measure/);
  assert.ok(w.manual);
});

test("breaking rules that did not cost anything stays silent", () => {
  const w = overrideWarnings([...many(6, 0.5, "no"), ...many(6, 0.4, "yes")]);
  assert.equal(w.reject, null);
  assert.equal(w.manual, null);
});

test("manual trades worse than strategy trades warn on manual only", () => {
  const w = overrideWarnings([...many(6, -0.6, null, null), ...many(8, 0.3, null, "S")]);
  assert.equal(w.reject, null);
  assert.match(w.manual.detail, /manual trades averaged −0\.60R over 6/);
});

test("a high reject share is mentioned, a small one is not", () => {
  const base = [...many(6, -0.5, "no"), ...many(6, 0.4, "yes")];
  assert.match(overrideWarnings(base, { skipped: 5, decided: 12 }).reject.detail, /rejected 5 of your last 12/);
  assert.doesNotMatch(overrideWarnings(base, { skipped: 1, decided: 12 }).reject.detail, /rejected 1/);
  assert.doesNotMatch(overrideWarnings(base, { skipped: 5, decided: 8 }).reject.detail, /rejected 5/);
});

test("trades with unknown R are ignored, not counted as zero", () => {
  const w = overrideWarnings([...many(6, null, "no"), ...many(6, 0.4, "yes")]);
  assert.equal(w.reject, null);
});
