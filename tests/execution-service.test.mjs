import assert from "node:assert/strict";
import test from "node:test";
import { decideIntent, handleBrokerSignal, haltTrading, reconcileOpenOrders, AUTO_PAUSE_AFTER_FAILURES } from "../apps/api/src/lib/execution/service.ts";
import { BrokerError } from "../apps/api/src/lib/brokers/types.ts";
import { requireInstrument } from "../packages/shared/src/instruments/registry.mjs";

const USER = "11111111-1111-1111-1111-111111111111";
const NOW = new Date("2026-11-25T12:00:30Z"); // a Wednesday

/** Just enough of the database for the execution service. */
function fakeDb({ approval = "approve_each", halted = false, maxPerMarket = 1, caps = null, totals = { openRisk: 0, lossToday: 0 } } = {}) {
  // The strategy each order belongs to, as it is now (tests change it to simulate a pause or an account move).
  const deployments = { "dep-1": { status: "active", mode: "broker", broker_connection_id: "conn-1" }, "dep-2": { status: "active", mode: "broker", broker_connection_id: "conn-1" } };
  const state = { intents: [], audit: [], failures: 0, paused: [], halted, deployments };
  const db = {
    state,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      if (text.startsWith("SELECT trading_halted_at IS NOT NULL")) return { rows: [{ halted: state.halted }] };
      if (text.startsWith("SELECT status, mode, broker_connection_id FROM strategy_deployments")) {
        const deployment = state.deployments[params[0]];
        return { rows: deployment ? [deployment] : [] };
      }
      if (text.startsWith("SELECT COUNT(*)::text AS count FROM order_intents WHERE deployment_id = $1 AND symbol = $2")) {
        const count = state.intents.filter((i) =>
          i.deployment_id === params[0] && i.symbol === params[1] && i.id !== params[2] &&
          ["pending_approval", "approved", "submitted", "open"].includes(i.state)).length;
        return { rows: [{ count: String(count) }] };
      }
      if (text.startsWith("SELECT name FROM strategy_deployments WHERE id = $1")) return { rows: [{ name: params[0] === "dep-1" ? "Trend pullback" : "Other strategy" }] };
      if (text.startsWith("UPDATE auth_users SET trading_halted_at = COALESCE")) { state.halted = true; return { rows: [] }; }
      // The account-wide caps (none unless a test sets them) and what all strategies together have on the account.
      if (text.startsWith("SELECT max_daily_loss_percent::text AS d")) return { rows: caps ? [{ d: caps.maxDailyLossPercent === null ? null : String(caps.maxDailyLossPercent), o: caps.maxOpenRiskPercent === null ? null : String(caps.maxOpenRiskPercent), cl: caps.cooldownLosses ?? null, ch: caps.cooldownHours ?? null }] : [] };
      if (text.startsWith("SELECT COALESCE(SUM(risk_amount), 0)::text AS risk")) return { rows: [{ risk: String(totals.openRisk) }] };
      if (text.startsWith("SELECT COALESCE(-SUM(LEAST(realized_pnl, 0)), 0)::text AS loss")) return { rows: [{ loss: String(totals.lossToday) }] };
      if (text.startsWith("SELECT realized_pnl::text AS pnl, closed_at")) return { rows: (totals.recent ?? []).map(([pnl, hoursAgo]) => ({ pnl: String(pnl), closed_at: new Date(NOW.getTime() - hoursAgo * 3_600_000) })) };
      if (text.startsWith("SELECT approval")) {
        return { rows: [{ approval, max_risk_percent: "1", max_daily_loss_percent: "3", max_open_positions: 2, max_per_market: maxPerMarket, max_leverage: "30" }] };
      }
      if (text.startsWith("SELECT account_currency, (-SUM(LEAST(realized_pnl, 0)))::text AS loss")) {
        const byCurrency = new Map();
        for (const intent of state.intents.filter((i) => i.deployment_id === params[0] && i.state === "closed" && i.realized_pnl < 0 && i.closed_today !== false)) {
          byCurrency.set(intent.account_currency, (byCurrency.get(intent.account_currency) ?? 0) - intent.realized_pnl);
        }
        return { rows: [...byCurrency].map(([account_currency, loss]) => ({ account_currency, loss: String(loss) })) };
      }
      if (text.startsWith("SELECT COUNT(*) FILTER (WHERE state IN ('approved', 'submitted', 'open'))")) {
        return { rows: [{ open: String(state.intents.filter((i) => ["approved", "submitted", "open"].includes(i.state)).length), loss: null }] };
      }
      if (text.startsWith("INSERT INTO order_intents")) {
        if (state.intents.some((i) => i.signal_id === params[3])) return { rows: [] };
        const intent = {
          id: `intent-${state.intents.length + 1}`, user_id: params[0], deployment_id: params[1], connection_id: params[2], signal_id: params[3], symbol: params[5],
          broker_symbol: params[6], direction: params[7], units: String(params[8]), planned_entry: String(params[9]), stop_loss: String(params[10]),
          take_profit: params[11] === null ? null : String(params[11]), risk_amount: String(params[12]), account_currency: params[13], state: params[14], expires_at: params[15],
          broker_position_id: null, fill_price: null,
        };
        state.intents.push(intent);
        return { rows: [{ id: intent.id }] };
      }
      if (text.startsWith("INSERT INTO execution_audit_log")) { state.audit.push(params[3]); return { rows: [] }; }
      if (text.startsWith("UPDATE order_intents SET state = 'submitted'")) {
        const intent = state.intents.find((i) => i.id === params[0] && i.state === "approved");
        if (!intent) return { rows: [] };
        intent.state = "submitted";
        return { rows: [{ ...intent }] };
      }
      if (text.startsWith("UPDATE order_intents SET state = $3, decided_at")) {
        const intent = state.intents.find((i) => i.id === params[0] && i.state === "pending_approval");
        if (!intent) return { rows: [] };
        intent.state = params[2];
        return { rows: [{ id: intent.id }] };
      }
      if (text.startsWith("SELECT v.definition FROM order_intents")) return { rows: [{ definition: { risk: { riskPercent: 1 } } }] };
      if (text.startsWith("UPDATE order_intents SET state = 'open'")) {
        Object.assign(state.intents.find((i) => i.id === params[0]), { state: "open", broker_position_id: params[2], fill_price: String(params[3]) });
        return { rows: [] };
      }
      if (text.startsWith("UPDATE order_intents SET state = 'failed'")) { state.intents.find((i) => i.id === params[0]).state = "failed"; return { rows: [] }; }
      if (text.startsWith("UPDATE order_intents SET state = $2, error")) { state.intents.find((i) => i.id === params[0]).state = params[1]; return { rows: [] }; }
      if (text.startsWith("UPDATE broker_connections SET consecutive_failures = 0")) { state.failures = 0; return { rows: [] }; }
      if (text.startsWith("UPDATE broker_connections SET consecutive_failures = consecutive_failures + 1")) {
        state.failures += 1;
        return { rows: [{ consecutive_failures: state.failures }] };
      }
      if (text.startsWith("UPDATE strategy_deployments SET status = 'paused'")) {
        state.paused.push(params[0]);
        return { rows: [{ id: "dep-1", name: "Trend pullback" }] };
      }
      if (text.startsWith("INSERT INTO deployment_events")) return { rows: [] };
      if (text.startsWith("SELECT DISTINCT connection_id")) {
        return { rows: [...new Set(state.intents.filter((i) => i.state === "open").map((i) => i.connection_id))].map((id) => ({ connection_id: id })) };
      }
      if (text.startsWith("SELECT * FROM order_intents WHERE connection_id")) return { rows: state.intents.filter((i) => i.state === "open").map((i) => ({ ...i })) };
      if (text.startsWith("UPDATE order_intents SET state = 'closed'")) {
        const intent = state.intents.find((i) => i.id === params[0] && i.state === "open");
        if (!intent) return { rows: [], rowCount: 0 };
        Object.assign(intent, { state: "closed", close_price: params[1], realized_pnl: params[2], exit_reason: params[3] });
        return { rows: [], rowCount: 1 };
      }
      if (text.startsWith("UPDATE order_intents SET state = 'cancelled'")) return { rows: [], rowCount: 0 };
      throw new Error(`Unexpected query: ${text.slice(0, 90)}`);
    },
  };
  db.setCaps = (nextCaps, nextTotals) => { caps = nextCaps; totals = nextTotals; };
  return db;
}

function fakeBroker(overrides = {}) {
  const calls = [];
  const adapter = {
    account: async () => ({ balance: 10_000, equity: 10_000, currency: "USD", marginAvailable: 9_000 }),
    quote: async () => ({ bid: 1.0999, ask: 1.1, time: NOW.toISOString() }),
    placeMarketOrder: async (_connection, order) => (calls.push(order), { orderId: "o1", positionId: "p1", fillPrice: 1.1, filledUnits: order.units }),
    listOpenPositions: async () => [],
    closedPosition: async () => ({ closePrice: 1.098, realizedPnl: -98.5, closedAt: NOW.toISOString() }),
    closePosition: async () => ({ closePrice: 1.1 }),
    ...overrides,
  };
  return { adapter, calls };
}

function deps(broker, notifications = []) {
  return {
    open: async () => ({ view: { status: "active", environment: "practice", label: "OANDA · Practice", accountCurrency: "USD", symbolMap: { "EUR/USD": "EUR_USD" } }, userId: USER, adapter: broker.adapter, connection: {}, consecutiveFailures: 0 }),
    rates: async () => ({}),
    notify: async (userId, input) => { notifications.push(input); },
    now: () => NOW,
  };
}

const signal = (overrides = {}) => ({
  signalId: "sig-1", deploymentId: "dep-1", deploymentName: "Trend pullback", userId: USER, versionId: "ver-1", connectionId: "conn-1",
  instrument: requireInstrument("EUR/USD"), direction: "BUY", stopLoss: 1.098, takeProfit: 1.104, strategyRiskPercent: 1,
  expiresAt: new Date(NOW.getTime() + 3_600_000), ...overrides,
});

test("approve-each: the order waits, nothing is sent, and the user is asked", async () => {
  const db = fakeDb();
  const broker = fakeBroker();
  const notifications = [];
  const outcome = await handleBrokerSignal(db, signal(), deps(broker, notifications));
  assert.equal(outcome.status, "NEW");
  assert.equal(db.state.intents[0].state, "pending_approval");
  assert.equal(broker.calls.length, 0);
  assert.equal(notifications[0].email.template, "trade-approval-request");

  const approved = await decideIntent(db, USER, outcome.intentId, "approve", deps(broker));
  assert.equal(approved.ok, true);
  assert.equal(db.state.intents[0].state, "open");
  assert.equal(broker.calls[0].stopLoss, 1.098, "the strategy's stop is attached to the order");
  assert.ok(db.state.audit.includes("approved") && db.state.audit.includes("filled"));
});

test("automatic mode places the order straight away, once per signal", async () => {
  const db = fakeDb({ approval: "auto" });
  const broker = fakeBroker();
  const first = await handleBrokerSignal(db, signal(), deps(broker));
  assert.equal(first.status, "FILLED");
  const again = await handleBrokerSignal(db, signal(), deps(broker));
  assert.equal(again.status, "SKIPPED");
  assert.equal(broker.calls.length, 1);
  assert.ok(broker.calls[0].units > 0 && broker.calls[0].units <= 100_000);
});

test("one trade per market at a time: the rules still being true an hour later does not open a second trade", async () => {
  const db = fakeDb({ approval: "auto" });
  const broker = fakeBroker();
  assert.equal((await handleBrokerSignal(db, signal({ signalId: "sig-1" }), deps(broker))).status, "FILLED");
  // The next hourly candle: same setup, new signal.
  const second = await handleBrokerSignal(db, signal({ signalId: "sig-2" }), deps(broker));
  assert.equal(second.status, "SKIPPED");
  assert.match(second.reason, /already open or waiting/);
  assert.equal(broker.calls.length, 1, "only one order reached the broker");
  assert.equal(db.state.intents.length, 1);

  // Once the first trade has closed, the next setup trades normally.
  db.state.intents[0].state = "closed";
  assert.equal((await handleBrokerSignal(db, signal({ signalId: "sig-3" }), deps(broker))).status, "FILLED");
  assert.equal(broker.calls.length, 2);

  // Another strategy on the same market is not blocked by this one.
  assert.equal((await handleBrokerSignal(db, signal({ signalId: "sig-4", deploymentId: "dep-2" }), deps(broker))).status, "FILLED");
});

test("trades per market is a setting: with 2 allowed, a second trade opens and a third is skipped", async () => {
  const db = fakeDb({ approval: "auto", maxPerMarket: 2 });
  const broker = fakeBroker();
  assert.equal((await handleBrokerSignal(db, signal({ signalId: "sig-1" }), deps(broker))).status, "FILLED");
  assert.equal((await handleBrokerSignal(db, signal({ signalId: "sig-2" }), deps(broker))).status, "FILLED");
  const third = await handleBrokerSignal(db, signal({ signalId: "sig-3" }), deps(broker));
  assert.equal(third.status, "SKIPPED");
  assert.match(third.reason, /Already 2 trades on this market/);
  assert.equal(broker.calls.length, 2);
});

test("filled and closed alerts name the strategy", async () => {
  const db = fakeDb({ approval: "auto" });
  const notifications = [];
  const broker = fakeBroker();
  await handleBrokerSignal(db, signal(), deps(broker, notifications));
  const filled = notifications.find((item) => item.email?.template === "order-filled");
  assert.match(filled.body, /^Trend pullback · /);
  assert.equal(filled.email.variables.strategyName, "Trend pullback");
  await reconcileOpenOrders(db, deps(broker, notifications));
  const closed = notifications.find((item) => item.email?.template === "position-closed");
  assert.match(closed.body, /^Trend pullback · Stop/);
  assert.equal(closed.email.variables.strategyName, "Trend pullback");
});

test("an order waiting for approval also blocks a second one", async () => {
  const db = fakeDb();
  const broker = fakeBroker();
  assert.equal((await handleBrokerSignal(db, signal({ signalId: "sig-1" }), deps(broker))).status, "NEW");
  const second = await handleBrokerSignal(db, signal({ signalId: "sig-2" }), deps(broker));
  assert.equal(second.status, "SKIPPED");
  assert.match(second.reason, /waiting for approval/);
});

test("approving an older order is refused if another trade on that market opened meanwhile", async () => {
  const db = fakeDb();
  const broker = fakeBroker();
  const first = await handleBrokerSignal(db, signal({ signalId: "sig-1" }), deps(broker));
  // An order left over from before this rule, already open on the same market.
  db.state.intents.push({ ...db.state.intents[0], id: "intent-old", signal_id: "sig-0", state: "open" });
  const approved = await decideIntent(db, USER, first.intentId, "approve", deps(broker));
  assert.equal(approved.ok, false);
  assert.match(approved.reason, /already open or waiting/);
  assert.equal(broker.calls.length, 0);
});

test("the kill switch blocks new orders", async () => {
  const db = fakeDb({ approval: "auto", halted: true });
  const outcome = await handleBrokerSignal(db, signal(), deps(fakeBroker()));
  assert.equal(outcome.status, "SKIPPED");
  assert.match(outcome.reason, /kill switch/);
});

test("an order whose levels no longer hold at the live price is not placed", async () => {
  const db = fakeDb({ approval: "auto" });
  const broker = fakeBroker({ quote: async () => ({ bid: 1.0975, ask: 1.0976, time: NOW.toISOString() }) });
  const outcome = await handleBrokerSignal(db, signal(), deps(broker));
  assert.equal(outcome.status, "SKIPPED");
  assert.equal(broker.calls.length, 0);
});

test(`${AUTO_PAUSE_AFTER_FAILURES} failed orders in a row pause the strategy and tell the user`, async () => {
  const db = fakeDb({ approval: "auto" });
  const notifications = [];
  const broker = fakeBroker({ placeMarketOrder: async () => { throw new BrokerError("rejected", "Market halted"); } });
  for (let index = 1; index <= AUTO_PAUSE_AFTER_FAILURES; index += 1) {
    await handleBrokerSignal(db, signal({ signalId: `sig-${index}` }), deps(broker, notifications));
  }
  assert.equal(db.state.paused.length, 1);
  assert.ok(notifications.some((item) => item.email?.template === "strategy-paused"));
});

test("reconcile records a position the broker closed (stop hit) with its result", async () => {
  const db = fakeDb({ approval: "auto" });
  const notifications = [];
  const broker = fakeBroker();
  await handleBrokerSignal(db, signal(), deps(broker));
  const summary = await reconcileOpenOrders(db, deps(broker, notifications));
  assert.equal(summary.closed, 1);
  const intent = db.state.intents[0];
  assert.equal(intent.state, "closed");
  assert.equal(intent.exit_reason, "Stop");
  assert.equal(intent.realized_pnl, -98.5);
  assert.equal(notifications.at(-1).email.template, "position-closed");
});

test("halting closes open positions when asked", async () => {
  const db = fakeDb({ approval: "auto" });
  const broker = fakeBroker();
  await handleBrokerSignal(db, signal(), deps(broker));
  const original = db.query.bind(db);
  db.query = async (sql, params) =>
    sql.includes("SELECT id, symbol FROM order_intents") ? { rows: db.state.intents.filter((i) => i.state === "open").map((i) => ({ id: i.id, symbol: i.symbol })) }
      : sql.includes("SELECT * FROM order_intents WHERE id = $1 AND state = 'open'") ? { rows: db.state.intents.filter((i) => i.id === params[0] && i.state === "open") }
      : original(sql, params);
  const result = await haltTrading(db, USER, { closePositions: true }, deps(broker));
  assert.equal(db.state.halted, true);
  assert.equal(result.closed, 1);
  assert.equal(db.state.intents[0].exit_reason, "Kill switch");
});

test("a waiting order is not sent once its strategy was paused, switched off broker mode or moved to another account", async () => {
  for (const [change, reason] of [
    [{ status: "paused" }, /no longer running in broker mode/],
    [{ mode: "signals" }, /no longer running in broker mode/],
    [{ broker_connection_id: "conn-2" }, /moved to another broker account/],
  ]) {
    const db = fakeDb();
    const broker = fakeBroker();
    const created = await handleBrokerSignal(db, signal(), deps(broker));
    assert.equal(created.status, "NEW");
    Object.assign(db.state.deployments["dep-1"], change);
    const approved = await decideIntent(db, USER, created.intentId, "approve", deps(broker));
    assert.equal(approved.ok, false);
    assert.match(approved.reason, reason);
    assert.equal(broker.calls.length, 0, "nothing reached the broker");
    assert.equal(db.state.intents[0].state, "cancelled");
  }
});

test("the daily loss limit converts losses made on another account's currency before adding them up", async () => {
  // Limit: 3% of the USD 10,000 account = USD 300. Today the strategy lost GBP 250 on the account it left.
  const lostInGbp = (db) => db.state.intents.push({ id: "old", deployment_id: "dep-1", symbol: "GBP/USD", state: "closed", realized_pnl: -250, account_currency: "GBP" });
  const withRates = (broker, rates) => ({ ...deps(broker), rates: async (pairs) => Object.fromEntries(Object.entries(rates).filter(([pair]) => pairs.includes(pair))) });

  // GBP 250 at 1.25 is USD 312.50: over the limit. Counted as 250 "dollars" it would have slipped under.
  const db = fakeDb({ approval: "auto" });
  lostInGbp(db);
  const blocked = await handleBrokerSignal(db, signal(), withRates(fakeBroker(), { "GBP/USD": 1.25 }));
  assert.equal(blocked.status, "SKIPPED");
  assert.match(blocked.reason, /daily limit/);

  // At 1.10 it is USD 275: under the limit, so the order goes ahead.
  const under = fakeDb({ approval: "auto" });
  lostInGbp(under);
  assert.equal((await handleBrokerSignal(under, signal(), withRates(fakeBroker(), { "GBP/USD": 1.1 }))).status, "FILLED");

  // No rate for the old currency: no guessing, no order.
  const unknown = fakeDb({ approval: "auto" });
  unknown.state.intents.push({ id: "old", deployment_id: "dep-1", symbol: "X", state: "closed", realized_pnl: -10, account_currency: "NGN" });
  const refused = await handleBrokerSignal(unknown, signal(), withRates(fakeBroker(), {}));
  assert.equal(refused.status, "SKIPPED");
  assert.match(refused.reason, /cannot be converted to USD/);
});

test("account-wide caps: a trade is skipped, with the reason, once all strategies together reach the daily loss cap", async () => {
  const db = fakeDb({ approval: "auto", caps: { maxDailyLossPercent: 3, maxOpenRiskPercent: null }, totals: { openRisk: 0, lossToday: 300 } }); // 3% of 10,000
  const broker = fakeBroker();
  const outcome = await handleBrokerSignal(db, signal(), deps(broker));
  assert.equal(outcome.status, "SKIPPED");
  assert.match(outcome.reason, /account-wide daily loss cap of 3%/);
  assert.equal(broker.calls.length, 0);
});

test("account-wide caps: the open-risk cap counts what other strategies already have at risk", async () => {
  // A 1% trade risks about 100 on 10,000; 150 is already at risk elsewhere and the cap is 2% (200).
  const blocked = await handleBrokerSignal(fakeDb({ approval: "auto", caps: { maxDailyLossPercent: null, maxOpenRiskPercent: 2 }, totals: { openRisk: 150, lossToday: 0 } }), signal(), deps(fakeBroker()));
  assert.equal(blocked.status, "SKIPPED");
  assert.match(blocked.reason, /over your 2% cap/);
  const allowed = await handleBrokerSignal(fakeDb({ approval: "auto", caps: { maxDailyLossPercent: null, maxOpenRiskPercent: 2 }, totals: { openRisk: 50, lossToday: 0 } }), signal(), deps(fakeBroker()));
  assert.equal(allowed.status, "FILLED");
});

test("account-wide caps: an approved order is checked again when it is sent", async () => {
  const db = fakeDb({ approval: "approve_each" });
  const broker = fakeBroker();
  const first = await handleBrokerSignal(db, signal(), deps(broker));
  assert.equal(first.status, "NEW");
  // Other strategies lose money while the order waits, and the user then sets a cap.
  db.setCaps({ maxDailyLossPercent: 3, maxOpenRiskPercent: null }, { openRisk: 0, lossToday: 400 });
  const decided = await decideIntent(db, USER, first.intentId, "approve", deps(broker));
  assert.equal(broker.calls.length, 0);
  assert.match(JSON.stringify(decided), /account-wide daily loss cap/);
});

test("cool-down: after the chosen number of losses in a row, no new trades until the hours have passed", async () => {
  const caps = { maxDailyLossPercent: null, maxOpenRiskPercent: null, cooldownLosses: 3, cooldownHours: 6 };
  // Three losses in a row, the latest 2 hours ago, then an older win.
  const recent = [[-50, 2], [-30, 5], [-20, 9], [40, 20]];
  const blocked = await handleBrokerSignal(fakeDb({ approval: "auto", caps, totals: { openRisk: 0, lossToday: 0, recent } }), signal(), deps(fakeBroker()));
  assert.equal(blocked.status, "SKIPPED");
  assert.match(blocked.reason, /Cool-down: 3 losing trades in a row.*about 4 more hours/);
  // The same streak, but the last loss was 7 hours ago: the cool-down is over.
  const over = await handleBrokerSignal(fakeDb({ approval: "auto", caps, totals: { openRisk: 0, lossToday: 0, recent: [[-50, 7], [-30, 9], [-20, 12]] } }), signal(), deps(fakeBroker()));
  assert.equal(over.status, "FILLED");
  // A win in between breaks the streak.
  const broken = await handleBrokerSignal(fakeDb({ approval: "auto", caps, totals: { openRisk: 0, lossToday: 0, recent: [[-50, 1], [30, 2], [-20, 3], [-10, 4]] } }), signal(), deps(fakeBroker()));
  assert.equal(broken.status, "FILLED");
});
