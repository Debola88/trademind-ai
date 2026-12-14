import assert from "node:assert/strict";
import test from "node:test";
import { luckCheck, normalCdf } from "../packages/shared/src/tester/luck-check.mjs";

test("the normal curve is right at known points", () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(normalCdf(-1.645) - 0.05) < 1e-3);
});

test("too little data gives no verdict", () => {
  assert.equal(luckCheck({ avgR: 0.2, stdR: 1, trades: 5, tries: 1 }), null);
  assert.equal(luckCheck({ avgR: null, stdR: 1, trades: 100, tries: 1 }), null);
  assert.equal(luckCheck({ avgR: 0.2, stdR: 0, trades: 100, tries: 1 }), null);
});

test("one try with a clear edge holds; the same result after many tries could be luck", () => {
  // t = 0.3 / (1/sqrt(100)) = 3: very unlikely by chance for one try
  const once = luckCheck({ avgR: 0.3, stdR: 1, trades: 100, tries: 1 });
  assert.equal(once.verdict, "holds");
  assert.ok(once.pSingle < 0.002);
  // A weaker edge, t = 1.8 (p about 3.6%): fine for one try, not after 20.
  const weak = { avgR: 0.18, stdR: 1, trades: 100 };
  assert.equal(luckCheck({ ...weak, tries: 1 }).verdict, "holds");
  const many = luckCheck({ ...weak, tries: 20 });
  assert.equal(many.verdict, "could_be_luck");
  assert.ok(many.pAdjusted > 0.5);
});

test("an average at or below zero is no edge, however many tries", () => {
  assert.equal(luckCheck({ avgR: -0.05, stdR: 1, trades: 200, tries: 1 }).verdict, "no_edge");
});

test("more tries never make the result look better", () => {
  const base = { avgR: 0.15, stdR: 1, trades: 150 };
  let last = 0;
  for (const tries of [1, 2, 5, 10, 50]) {
    const p = luckCheck({ ...base, tries }).pAdjusted;
    assert.ok(p >= last);
    last = p;
  }
});
