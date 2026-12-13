import assert from "node:assert/strict";
import test from "node:test";
import { finishMetaTraderFlow, startMetaTraderFlow } from "../apps/web/src/lib/server/broker-flows.ts";
import { PLAN_LIMITS, ADMIN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";

const free = { id: "u1", email: "f@x", role: "user", plan: "free" };

test("MetaTrader by login is Pro: Free users are refused before anything is created at MetaApi", async () => {
  const started = await startMetaTraderFlow(free, { platform: "mt5", server: "Broker-Demo", login: "123", password: "x", environment: "practice" });
  assert.equal(started.status, 403);
  assert.equal(started.body.code, "PRO_FEATURE");
  assert.match(started.body.error, /own MetaApi token/, "the free route is named");
  const finished = await finishMetaTraderFlow(free, "abcdefgh-1234", { environment: "practice" });
  assert.equal(finished.status, 403);
  assert.deepEqual([PLAN_LIMITS.free.metatraderLogin, PLAN_LIMITS.pro.metatraderLogin, ADMIN_LIMITS.metatraderLogin], [false, true, true]);
});
