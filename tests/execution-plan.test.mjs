import assert from "node:assert/strict";
import test from "node:test";
import { shortPrice } from "../packages/shared/src/execution/plan.mjs";
test("prices in messages are rounded to a usable number of digits", () => {
  assert.equal(shortPrice(1.07599536), "1.07600");
  assert.equal(shortPrice(152.3456789), "152.35");
  assert.equal(shortPrice(5321.98765), "5322.0");
  assert.equal(shortPrice(12.123456), "12.123");
});
