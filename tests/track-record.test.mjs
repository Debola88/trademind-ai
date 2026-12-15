import assert from "node:assert/strict";
import test from "node:test";
import { GENESIS_HASH, canonicalJson, entryHash, verifyChain } from "../packages/shared/src/record/ledger.mjs";

const D = "11111111-1111-1111-1111-111111111111";
function chain(count) {
  const entries = [];
  let prevHash = GENESIS_HASH;
  for (let seq = 1; seq <= count; seq += 1) {
    const e = { seq, kind: "signal", sourceKey: `signal:${seq}`, payload: { symbol: "US30", entry: "100.5", n: seq }, recordedAt: `2026-12-15T10:0${seq}:00.000Z`, prevHash };
    e.entryHash = entryHash({ ...e, deploymentId: D });
    entries.push(e);
    prevHash = e.entryHash;
  }
  return entries;
}

test("the same data hashes the same whatever order its keys come in", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [1, null], c: "x" } }), canonicalJson({ a: { c: "x", d: [1, null] }, b: 1 }));
  assert.equal(canonicalJson({ a: undefined, b: 1 }), '{"b":1}');
  assert.throws(() => canonicalJson({ a: Infinity }));
  assert.throws(() => canonicalJson({ a: () => 1 }));
});

test("an untouched chain verifies and reports its head", () => {
  const entries = chain(4);
  const check = verifyChain(D, entries);
  assert.deepEqual([check.ok, check.count, check.head], [true, 4, entries[3].entryHash]);
  assert.equal(verifyChain(D, []).ok, true);
});

test("changing a sealed entry is found at that entry", () => {
  const entries = chain(4);
  entries[1] = { ...entries[1], payload: { ...entries[1].payload, entry: "99.0" } };
  const check = verifyChain(D, entries);
  assert.deepEqual([check.ok, check.brokenAt], [false, 2]);
  assert.match(check.reason, /changed after it was sealed/);
});

test("removing, reordering or re-hashing an entry is found", () => {
  const entries = chain(4);
  assert.deepEqual([verifyChain(D, [entries[0], entries[2], entries[3]]).ok, verifyChain(D, [entries[0], entries[2], entries[3]]).brokenAt], [false, 2]);
  assert.equal(verifyChain(D, [entries[1], entries[0], entries[2]]).ok, false);
  // A forger who recomputes one entry's hash still breaks the next entry's link.
  const forged = chain(3);
  forged[0] = { ...forged[0], payload: { symbol: "US30", entry: "1", n: 1 } };
  forged[0].entryHash = entryHash({ ...forged[0], deploymentId: D });
  const check = verifyChain(D, forged);
  assert.deepEqual([check.ok, check.brokenAt], [false, 2]);
  // Moving an entry into another deployment's chain does not verify either.
  assert.equal(verifyChain("22222222-2222-2222-2222-222222222222", chain(2)).ok, false);
});

import { realityGap, sealedTradeR } from "../packages/shared/src/record/gap.mjs";

const opened = (id, at) => ({ seq: 0, kind: "trade_opened", sourceKey: `paper_opened:${id}`, payload: { openedAt: at } });
const closed = (id, at, pnlUsd, riskUsd = "100") => ({ seq: 0, kind: "trade_closed", sourceKey: `paper_closed:${id}`, payload: { tradeSource: `paper_opened:${id}`, closedAt: at, pnlUsd, riskUsd } });

test("sealed R counts only trades sealed as both opened and closed, under the current rules", () => {
  const entries = [
    opened("a", "2026-12-01T10:00:00Z"), closed("a", "2026-12-01T12:00:00Z", "200"),
    closed("ghost", "2026-12-02T12:00:00Z", "500"), // closed with no sealed opening: not counted
    { seq: 0, kind: "event", sourceKey: "event:1", payload: { toVersionId: "v2", at: "2026-12-03T00:00:00Z" } },
    opened("b", "2026-12-02T10:00:00Z"), closed("b", "2026-12-04T10:00:00Z", "-100"), // opened under the older rules
    opened("c", "2026-12-05T10:00:00Z"), closed("c", "2026-12-05T11:00:00Z", "50", "0"), // no risk recorded
    opened("d", "2026-12-06T10:00:00Z"), closed("d", "2026-12-06T11:00:00Z", "-50"),
  ];
  assert.deepEqual(sealedTradeR(entries), [-0.5]);
  assert.deepEqual(sealedTradeR(entries.slice(0, 2)), [2]);
});

test("the reality gap says 'too few' until there is enough, then compares with a range", () => {
  assert.equal(realityGap({ avgR: 0.3 }, [1, -1, 1]).verdict, "too_few");
  assert.equal(realityGap(null, Array(20).fill(0.1)).verdict, "untested");
  const alternating = Array.from({ length: 40 }, (_, i) => (i % 2 ? 1 : -1) + 0.1); // mean 0.1
  const near = realityGap({ avgR: 0.15 }, alternating);
  assert.equal(near.verdict, "consistent");
  assert.ok(near.low < 0.1 && near.high > 0.1 && Math.abs(near.gapR + 0.05) < 1e-9);
  const promised = realityGap({ avgR: 0.9 }, alternating);
  assert.equal(promised.verdict, "below");
  assert.equal(realityGap({ avgR: -0.9 }, alternating).verdict, "above");
});
