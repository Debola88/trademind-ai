import assert from "node:assert/strict";
import test from "node:test";
import { finishMetaTraderFlow, listBrokerAccountsFlow, saveBrokerConnectionFlow, startMetaTraderFlow } from "../apps/web/src/lib/server/broker-flows.ts";
import { PLAN_LIMITS, ADMIN_LIMITS } from "../packages/shared/src/tester/entitlements.mjs";

const free = { id: "u1", email: "f@x", role: "user", plan: "free" };

test("MetaTrader is Pro: Free users are refused before anything is created at MetaApi", async () => {
  const started = await startMetaTraderFlow(free, { platform: "mt5", server: "Broker-Demo", login: "123", password: "x", environment: "practice" });
  assert.equal(started.status, 403);
  assert.equal(started.body.code, "PRO_FEATURE");
  assert.match(started.body.error, /MetaTrader is part of Pro/);
  const finished = await finishMetaTraderFlow(free, "abcdefgh-1234", { environment: "practice" });
  assert.equal(finished.status, 403);
  assert.deepEqual([PLAN_LIMITS.free.metatraderLogin, PLAN_LIMITS.pro.metatraderLogin, ADMIN_LIMITS.metatraderLogin], [false, true, true]);
});

test("Free users cannot connect MetaTrader with their own MetaApi token either", async () => {
  const body = { broker: "metaapi", environment: "practice", credentials: { token: "own-token" }, accountId: "abc" };
  for (const flow of [listBrokerAccountsFlow, saveBrokerConnectionFlow]) {
    const result = await flow(free, body);
    assert.equal(result.status, 403);
    assert.equal(result.body.code, "PRO_FEATURE");
  }
});

test("each plan includes a set number of MetaTrader logins, editable by the owner", async () => {
  const { EDITABLE_LIMITS, validateLimitOverrides } = await import("../packages/shared/src/tester/entitlements.mjs");
  assert.deepEqual([PLAN_LIMITS.free.metatraderAccounts, PLAN_LIMITS.pro.metatraderAccounts], [0, 1]);
  assert.ok(EDITABLE_LIMITS.some((item) => item.key === "metatraderAccounts"));
  assert.equal(validateLimitOverrides({ pro: { metatraderAccounts: 2 } }).ok, true);
  assert.equal(validateLimitOverrides({ pro: { metatraderAccounts: 99 } }).ok, false);
  assert.equal(ADMIN_LIMITS.metatraderAccounts > 100, true);
});
