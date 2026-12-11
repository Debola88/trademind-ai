import assert from "node:assert/strict";
import test from "node:test";
import { planBrokerOrder } from "../packages/shared/src/execution/plan.mjs";
import { brokerSymbolRank, matchBrokerSymbol, requireInstrument } from "../packages/shared/src/instruments/registry.mjs";
import { resolveSymbolMap } from "../apps/api/src/lib/brokers/resolve.ts";
import { BROKER_DIRECTORY, brokerDirectory } from "../apps/api/src/lib/brokers/directory.ts";
import { BROKER_IDS } from "../apps/api/src/lib/brokers/registry.ts";
import { oanda } from "../apps/api/src/lib/brokers/oanda.ts";
import { capital } from "../apps/api/src/lib/brokers/capital.ts";
import { ig } from "../apps/api/src/lib/brokers/ig.ts";
import { metaapi } from "../apps/api/src/lib/brokers/metaapi.ts";
import { ctrader } from "../apps/api/src/lib/brokers/ctrader.ts";
import { BrokerError, roundDownToStep } from "../apps/api/src/lib/brokers/types.ts";
import { authoriseUrl, verifyState } from "../apps/api/src/lib/brokers/ctrader-oauth.ts";

const eurusd = requireInstrument("EUR/USD");
const limits = { maxRiskPercent: 1, maxLeverage: 30, maxOpenPositions: 2, maxDailyLossPercent: 3 };

// ---------------------------------------------------------------- planning

test("orders are sized from the live price, the user's risk limit and the stop", () => {
  const plan = planBrokerOrder({
    instrument: eurusd, signal: { direction: "BUY", stopLoss: 1.098, takeProfit: 1.106 }, quote: { bid: 1.0999, ask: 1.1 },
    balance: 10_000, accountCurrency: "USD", strategyRiskPercent: 2, limits, openPositions: 0, lossToday: 0,
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.entry, 1.1, "buys fill at the ask");
  assert.equal(plan.riskPercent, 1, "the user's limit caps the strategy's 2%");
  assert.ok(plan.riskAmount <= 100);
  assert.equal(plan.units, plan.lots * 100_000);
});

test("orders are refused past the levels, at the position limit, or after the daily loss limit", () => {
  const base = { instrument: eurusd, signal: { direction: "BUY", stopLoss: 1.098, takeProfit: 1.106 }, quote: { bid: 1.0999, ask: 1.1 }, balance: 10_000, accountCurrency: "USD", strategyRiskPercent: 1, limits, openPositions: 0, lossToday: 0 };
  assert.match(planBrokerOrder({ ...base, quote: { bid: 1.0975, ask: 1.0976 } }).reason, /moved past/);
  assert.match(planBrokerOrder({ ...base, openPositions: 2 }).reason, /limit of 2 open positions/);
  assert.match(planBrokerOrder({ ...base, lossToday: 300 }).reason, /3% daily limit/);
  assert.match(planBrokerOrder({ ...base, accountCurrency: "NGN" }).reason, /exchange rate|convert/i);
  assert.match(planBrokerOrder({ ...base, minRewardRisk: 5 }).reason, /below the strategy's 5R minimum/);
});

test("sizes are rounded down to a broker's step, never up", () => {
  assert.equal(roundDownToStep(1.239, 0.01), 1.23);
  assert.equal(roundDownToStep(45_678.9, 1), 45_678);
  assert.equal(roundDownToStep(0.3, 0.1), 0.3);
});

// ---------------------------------------------------------------- a fake broker

/** Routes requests by method and path to canned answers, recording each request. */
function fakeFetch(routes) {
  const requests = [];
  const impl = async (url, init = {}) => {
    const parsed = new URL(url);
    const key = `${init.method ?? "GET"} ${parsed.pathname}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({ key, url: parsed, headers: init.headers ?? {}, body });
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request ${key}`);
    const answer = typeof route === "function" ? route({ url: parsed, body, headers: init.headers ?? {} }) : route;
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200, headers: answer.headers ?? {} });
  };
  impl.requests = requests;
  return impl;
}

const order = (overrides = {}) => ({
  brokerSymbol: "EUR_USD", instrument: eurusd, direction: "SELL", units: 12_345.67, stopLoss: 1.1021234, takeProfit: 1.0951234, clientOrderId: "intent-1", ...overrides,
});

// ---------------------------------------------------------------- OANDA

test("OANDA: market order with stop and target attached, units signed and rounded, prices at OANDA's precision", async () => {
  const fetch = fakeFetch({
    "GET /v3/accounts/101/instruments": { body: { instruments: [{ name: "EUR_USD", displayPrecision: 5, tradeUnitsPrecision: 0, minimumTradeSize: "1" }] } },
    "POST /v3/accounts/101/orders": { status: 201, body: { orderFillTransaction: { id: "9", price: "1.09912", units: "-12345", tradeOpened: { tradeID: "77", units: "-12345", price: "1.09912" } } } },
  });
  const result = await oanda.placeMarketOrder({ environment: "practice", accountId: "101", credentials: { token: "tok" }, fetch }, order());
  assert.deepEqual(result, { orderId: "9", positionId: "77", fillPrice: 1.09912, filledUnits: 12345 });
  const sent = fetch.requests[1];
  assert.equal(sent.url.origin, "https://api-fxpractice.oanda.com");
  assert.equal(sent.headers.authorization, "Bearer tok");
  assert.equal(sent.body.order.units, "-12345");
  assert.equal(sent.body.order.stopLossOnFill.price, "1.10212");
  assert.equal(sent.body.order.takeProfitOnFill.price, "1.09512");
  assert.equal(sent.body.order.timeInForce, "FOK");
});

test("OANDA: a cancelled order becomes a coded error; HTTP errors never echo the token", async () => {
  const cancelled = fakeFetch({
    "GET /v3/accounts/101/instruments": { body: { instruments: [{ name: "EUR_USD", displayPrecision: 5, tradeUnitsPrecision: 0, minimumTradeSize: "1" }] } },
    "POST /v3/accounts/101/orders": { status: 201, body: { orderCancelTransaction: { reason: "INSUFFICIENT_MARGIN" } } },
  });
  await assert.rejects(oanda.placeMarketOrder({ environment: "live", accountId: "101", credentials: { token: "tok" }, fetch: cancelled }, order()), (error) => error instanceof BrokerError && error.code === "insufficient_margin");
  const denied = fakeFetch({ "GET /v3/accounts": { status: 401, body: { errorMessage: "Insufficient authorization to perform request with token tok" } } });
  await assert.rejects(oanda.listAccounts({ token: "tok" }, "practice", denied), (error) => error.code === "auth" && error.message.includes("[redacted]") && !/\btok\b/.test(error.message));
});

// ---------------------------------------------------------------- Capital.com

const capitalSession = { status: 200, headers: { cst: "c1", "x-security-token": "s1" }, body: { currentAccountId: "ACC" } };

test("Capital.com: opens a session, sizes in the market's lots, confirms the deal", async () => {
  const fetch = fakeFetch({
    "POST /api/v1/session": capitalSession,
    "GET /api/v1/markets/EURUSD": { body: { instrument: { epic: "EURUSD", lotSize: 1 }, dealingRules: { minDealSize: { value: 100 }, minSizeIncrement: { value: 1 } }, snapshot: { bid: 1.0999, offer: 1.1, marketStatus: "TRADEABLE" } } },
    "POST /api/v1/positions": { body: { dealReference: "o_1" } },
    "GET /api/v1/confirms/o_1": { body: { dealStatus: "ACCEPTED", dealId: "D1", affectedDeals: [{ dealId: "P1" }], level: 1.0999, size: 12345 } },
  });
  const connection = { environment: "practice", accountId: "ACC", credentials: { apiKey: "key", identifier: "me@x", password: "pw" }, fetch };
  const result = await capital.placeMarketOrder(connection, order({ brokerSymbol: "EURUSD" }));
  assert.deepEqual(result, { orderId: "o_1", positionId: "P1", fillPrice: 1.0999, filledUnits: 12345 });
  assert.equal(fetch.requests[0].url.origin, "https://demo-api-capital.backend-capital.com");
  const placed = fetch.requests.find((request) => request.key === "POST /api/v1/positions");
  assert.equal(placed.headers.CST, "c1");
  assert.deepEqual({ size: placed.body.size, stop: placed.body.stopLevel, profit: placed.body.profitLevel, direction: placed.body.direction }, { size: 12345, stop: 1.10212, profit: 1.09512, direction: "SELL" });
  // One session per connection within a run.
  assert.equal(fetch.requests.filter((request) => request.key === "POST /api/v1/session").length, 1);
});

test("Capital.com: a rejected confirmation carries the broker's reason", async () => {
  const fetch = fakeFetch({
    "POST /api/v1/session": capitalSession,
    "GET /api/v1/markets/EURUSD": { body: { instrument: { epic: "EURUSD", lotSize: 1 }, dealingRules: { minDealSize: { value: 100 } }, snapshot: { bid: 1, offer: 1, marketStatus: "TRADEABLE" } } },
    "POST /api/v1/positions": { body: { dealReference: "o_2" } },
    "GET /api/v1/confirms/o_2": { body: { dealStatus: "REJECTED", reason: "RISK_CHECK_INSUFFICIENT_FUNDS" } },
  });
  await assert.rejects(
    capital.placeMarketOrder({ environment: "practice", accountId: "ACC", credentials: { apiKey: "k", identifier: "i", password: "p" }, fetch }, order({ brokerSymbol: "EURUSD" })),
    (error) => error.code === "insufficient_margin" && /RISK_CHECK_INSUFFICIENT_FUNDS/.test(error.message),
  );
});

// ---------------------------------------------------------------- IG

test("IG: sizes in contracts from the market's contract size and closes with _method DELETE", async () => {
  const fetch = fakeFetch({
    "POST /gateway/deal/session": { status: 200, headers: { cst: "c", "x-security-token": "s" }, body: { currentAccountId: "Z1" } },
    "GET /gateway/deal/markets/CS.D.EURUSD.CFD.IP": { body: { instrument: { epic: "CS.D.EURUSD.CFD.IP", contractSize: "10000", currencies: [{ code: "USD", isDefault: true }] }, dealingRules: { minDealSize: { value: 0.5 } }, snapshot: { bid: 1.0999, offer: 1.1, marketStatus: "TRADEABLE" } } },
    "POST /gateway/deal/positions/otc": ({ headers }) => ({ body: { dealReference: headers._method === "DELETE" ? "close_1" : "open_1" } }),
    "GET /gateway/deal/confirms/open_1": { body: { dealStatus: "ACCEPTED", dealId: "DI1", level: 1.0999, size: 1.23 } },
    "GET /gateway/deal/positions/DI1": { body: { position: { direction: "SELL", size: 1.23 } } },
    "GET /gateway/deal/confirms/close_1": { body: { dealStatus: "ACCEPTED", dealId: "DI2", level: 1.0985 } },
  });
  const connection = { environment: "practice", accountId: "Z1", credentials: { apiKey: "k", username: "u", password: "p" }, fetch };
  const opened = await ig.placeMarketOrder(connection, order({ brokerSymbol: "CS.D.EURUSD.CFD.IP" }));
  assert.equal(opened.positionId, "DI1");
  const placed = fetch.requests.find((request) => request.key === "POST /gateway/deal/positions/otc");
  assert.equal(placed.body.size, 1.23, "12,345.67 units / 10,000 per contract, rounded down");
  assert.equal(placed.body.currencyCode, "USD");
  assert.equal(placed.body.expiry, "-");
  const closed = await ig.closePosition(connection, "DI1", "CS.D.EURUSD.CFD.IP");
  assert.equal(closed.closePrice, 1.0985);
  const closeRequest = fetch.requests.filter((request) => request.key === "POST /gateway/deal/positions/otc").at(-1);
  assert.equal(closeRequest.headers._method, "DELETE");
  assert.equal(closeRequest.body.direction, "BUY", "closing a short buys");
});

// ---------------------------------------------------------------- MetaApi

test("MetaApi: lots from the broker's own contract size; practice connections skip real accounts", async () => {
  const fetch = fakeFetch({
    "GET /users/current/accounts": {
      body: [
        { _id: "demo1", name: "Demo", login: "123", server: "Broker-Demo", region: "london" },
        { _id: "real1", name: "Real", login: "456", server: "Broker-Live", region: "london" },
      ],
    },
    "GET /users/current/accounts/demo1/account-information": { body: { balance: 5000, currency: "USD", type: "ACCOUNT_TRADE_MODE_DEMO" } },
    "GET /users/current/accounts/real1/account-information": { body: { balance: 9000, currency: "USD", type: "ACCOUNT_TRADE_MODE_REAL" } },
  });
  const accounts = await metaapi.listAccounts({ token: "t" }, "practice", fetch);
  assert.deepEqual(accounts.map((account) => account.id), ["demo1"]);
  assert.deepEqual(accounts[0].credentials, { region: "london" });

  const trade = fakeFetch({
    "GET /users/current/accounts/demo1/symbols/EURUSDm/specification": { body: { symbol: "EURUSDm", contractSize: 100000, minVolume: 0.01, maxVolume: 200, volumeStep: 0.01, digits: 5 } },
    "POST /users/current/accounts/demo1/trade": { body: { numericCode: 10009, stringCode: "TRADE_RETCODE_DONE", orderId: "5", positionId: "55" } },
    "GET /users/current/accounts/demo1/positions/55": { body: { openPrice: 1.09991, volume: 0.12 } },
  });
  const connection = { environment: "practice", accountId: "demo1", credentials: { token: "t", region: "london" }, fetch: trade };
  const result = await metaapi.placeMarketOrder(connection, order({ brokerSymbol: "EURUSDm" }));
  assert.equal(result.filledUnits, 12_000);
  const sent = trade.requests.find((request) => request.key.startsWith("POST"));
  assert.equal(sent.url.host, "mt-client-api-v1.london.agiliumtrade.ai");
  assert.deepEqual({ actionType: sent.body.actionType, volume: sent.body.volume, stopLoss: sent.body.stopLoss }, { actionType: "ORDER_TYPE_SELL", volume: 0.12, stopLoss: 1.10212 });
});

test("MetaApi: broker return codes become coded errors", async () => {
  const trade = fakeFetch({
    "GET /users/current/accounts/demo1/symbols/EURUSD/specification": { body: { symbol: "EURUSD", contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, digits: 5 } },
    "POST /users/current/accounts/demo1/trade": { body: { numericCode: 10019, stringCode: "TRADE_RETCODE_NO_MONEY" } },
  });
  await assert.rejects(
    metaapi.placeMarketOrder({ environment: "practice", accountId: "demo1", credentials: { token: "t" }, fetch: trade }, order({ brokerSymbol: "EURUSD" })),
    (error) => error.code === "insufficient_margin",
  );
});

// ---------------------------------------------------------------- cTrader

/** A stand-in for cTrader's WebSocket: answers requests by payload type. */
function fakeCtrader(handlers) {
  const sent = [];
  class FakeSocket {
    constructor() {
      this.listeners = {};
      setTimeout(() => this.emit("open", {}), 0);
    }
    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    }
    emit(type, event) {
      for (const listener of this.listeners[type] ?? []) listener(event);
    }
    send(raw) {
      const message = JSON.parse(raw);
      sent.push(message);
      const replies = handlers[message.payloadType]?.(message.payload) ?? [{ payloadType: message.payloadType + 1, payload: {} }];
      for (const reply of replies) {
        const withId = reply.event ? { payloadType: reply.payloadType, payload: reply.payload } : { ...reply, clientMsgId: message.clientMsgId };
        setTimeout(() => this.emit("message", { data: JSON.stringify(withId) }), 0);
      }
    }
    close() {}
  }
  return { FakeSocket, sent };
}

test("cTrader: authenticates app and account, sends volume in hundredths and stops relative to the live price", async () => {
  process.env.CTRADER_CLIENT_ID = "app";
  process.env.CTRADER_CLIENT_SECRET = "secret";
  const { FakeSocket, sent } = fakeCtrader({
    2116: () => [{ payloadType: 2117, payload: { symbol: [{ symbolId: 1, digits: 5, lotSize: 10_000_000, minVolume: 100_000, stepVolume: 100_000 }] } }],
    2127: () => [{ payloadType: 2128, payload: {} }, { event: true, payloadType: 2131, payload: { symbolId: 1, bid: 109_990, ask: 110_000 } }],
    2106: () => [{ event: true, payloadType: 2126, payload: { executionType: 3, position: { positionId: 42, price: 1.0999, tradeData: { volume: 1_200_000 } }, deal: { orderId: 7, executionPrice: 1.0999 } } }],
  });
  const original = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  try {
    const result = await ctrader.placeMarketOrder(
      { environment: "practice", accountId: "555", credentials: { accessToken: "user-token" }, fetch },
      order({ brokerSymbol: "1" }),
    );
    assert.deepEqual(result, { orderId: "7", positionId: "42", fillPrice: 1.0999, filledUnits: 12_000 });
  } finally {
    globalThis.WebSocket = original;
  }
  assert.deepEqual(sent.map((message) => message.payloadType).slice(0, 2), [2100, 2102]);
  const newOrder = sent.find((message) => message.payloadType === 2106).payload;
  assert.equal(newOrder.volume, 1_200_000, "12,345.67 units → 1,234,567 hundredths, rounded down to the 100,000 step");
  assert.equal(newOrder.tradeSide, 2);
  // Sell fills at the bid (1.0999); the stop 1.1021234 is 0.0022234 away.
  assert.equal(newOrder.relativeStopLoss, Math.round((1.1021234 - 1.0999) * 100_000));
});

test("cTrader OAuth state is signed, bound to the user and short-lived", () => {
  process.env.CTRADER_CLIENT_ID = "app";
  const url = new URL(authoriseUrl("user-1", "practice", 1_000_000));
  const state = url.searchParams.get("state");
  assert.equal(url.searchParams.get("scope"), "trading");
  assert.deepEqual(verifyState(state, "user-1", 1_000_000 + 60_000), { environment: "practice" });
  assert.equal(verifyState(state, "user-2", 1_000_000 + 60_000), null);
  assert.equal(verifyState(state, "user-1", 1_000_000 + 11 * 60_000), null);
  assert.equal(verifyState(state.replace("practice", "live"), "user-1", 1_000_000), null);
});

// ---------------------------------------------------------------- broker directory

test("directory: every named broker connects through a real adapter, with steps for each route", () => {
  const ids = new Set();
  for (const broker of brokerDirectory()) {
    assert.ok(!ids.has(broker.id), `duplicate ${broker.id}`);
    ids.add(broker.id);
    assert.ok(broker.routes.length > 0, `${broker.name} has no way to connect`);
    for (const route of broker.routes) {
      assert.ok(BROKER_IDS.includes(route), `${broker.name} routes to unknown adapter ${route}`);
      assert.ok(broker.steps[route]?.length > 0, `${broker.name} has no steps for ${route}`);
    }
    // A MetaTrader route needs MetaTrader on the platform list, and cTrader likewise.
    if (broker.routes.includes("metaapi")) assert.ok(broker.platforms.some((p) => p === "mt4" || p === "mt5"), broker.name);
    if (broker.routes.includes("ctrader")) assert.ok(broker.platforms.includes("ctrader"), broker.name);
  }
  assert.ok(BROKER_DIRECTORY.some((broker) => broker.id === "exness"));
  // One alphabetical list, no grouping.
  const names = BROKER_DIRECTORY.map((broker) => broker.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  assert.ok(BROKER_DIRECTORY.every((broker) => !("group" in broker)));
});

test("symbols: broker decorations map to the market; cent symbols do not", () => {
  for (const [name, expected] of [["EURUSDm", "EUR/USD"], ["XAUUSDm", "XAU/USD"], ["EURUSD+", "EUR/USD"], ["EURUSDmicro", "EUR/USD"], ["#EURUSD", "EUR/USD"], ["EURUSD.r", "EUR/USD"], ["GBPUSDpro", "GBP/USD"], ["EURUSDc", null]]) {
    assert.equal(matchBrokerSymbol("metaapi", name)?.symbol ?? null, expected, name);
  }
});

test("MetaApi: cent accounts are left out, and an account list of only cent accounts says why", async () => {
  const mixed = fakeFetch({
    "GET /users/current/accounts": { body: [{ _id: "cent1", name: "Cent", login: "1", server: "Exness-MT5Trial", region: "london" }, { _id: "std1", name: "Standard", login: "2", server: "Exness-MT5Trial", region: "london" }] },
    "GET /users/current/accounts/cent1/account-information": { body: { balance: 100000, currency: "USC", type: "ACCOUNT_TRADE_MODE_DEMO" } },
    "GET /users/current/accounts/std1/account-information": { body: { balance: 1000, currency: "USD", type: "ACCOUNT_TRADE_MODE_DEMO" } },
  });
  assert.deepEqual((await metaapi.listAccounts({ token: "t" }, "practice", mixed)).map((account) => account.id), ["std1"]);

  const centOnly = fakeFetch({
    "GET /users/current/accounts": { body: [{ _id: "cent1", name: "Cent", login: "1", server: "Exness-MT5Trial", region: "london" }] },
    "GET /users/current/accounts/cent1/account-information": { body: { balance: 100000, currency: "USC", type: "ACCOUNT_TRADE_MODE_DEMO" } },
  });
  await assert.rejects(metaapi.listAccounts({ token: "t" }, "practice", centOnly), (error) => error instanceof BrokerError && /cent accounts/.test(error.message));
});

// ---------------------------------------------------------------- precision and safety

test("OANDA: orders only open trades, never close or shrink one already open", async () => {
  const fetch = fakeFetch({
    "GET /v3/accounts/101/instruments": { body: { instruments: [{ name: "EUR_USD", displayPrecision: 5, tradeUnitsPrecision: 0, minimumTradeSize: "1" }] } },
    "POST /v3/accounts/101/orders": { status: 201, body: { orderFillTransaction: { id: "9", price: "1.0999", units: "-12345", tradeOpened: { tradeID: "77", units: "-12345", price: "1.0999" } } } },
  });
  await oanda.placeMarketOrder({ environment: "practice", accountId: "101", credentials: { token: "t" }, fetch }, order());
  const sent = fetch.requests.find((request) => request.key === "POST /v3/accounts/101/orders");
  assert.equal(sent.body.order.positionFill, "OPEN_ONLY");
});

test("IG: stop and target are sent at the market's precision", async () => {
  const fetch = fakeFetch({
    "POST /gateway/deal/session": { status: 200, headers: { cst: "c1", "x-security-token": "s1" }, body: { currentAccountId: "A1" } },
    "GET /gateway/deal/markets/CS.D.EURUSD.CFD.IP": { body: { instrument: { epic: "CS.D.EURUSD.CFD.IP", contractSize: "10000", currencies: [{ code: "USD", isDefault: true }] }, dealingRules: { minDealSize: { value: 0.5 } }, snapshot: { bid: 1.0999, offer: 1.1, marketStatus: "TRADEABLE", decimalPlacesFactor: 5 } } },
    "POST /gateway/deal/positions/otc": { body: { dealReference: "ref1" } },
    "GET /gateway/deal/confirms/ref1": { body: { dealStatus: "ACCEPTED", dealId: "DI1", level: 1.0999, size: 1.23 } },
  });
  await ig.placeMarketOrder({ environment: "practice", accountId: "A1", credentials: { apiKey: "k", username: "u", password: "p" }, fetch }, order({ brokerSymbol: "CS.D.EURUSD.CFD.IP" }));
  const placed = fetch.requests.find((request) => request.key === "POST /gateway/deal/positions/otc");
  assert.deepEqual({ stop: placed.body.stopLevel, limit: placed.body.limitLevel }, { stop: 1.10212, limit: 1.09512 });
});

test("cTrader: stop and target distances are whole ticks of the symbol (JPY pairs, gold)", async () => {
  process.env.CTRADER_CLIENT_ID = "app";
  process.env.CTRADER_CLIENT_SECRET = "secret";
  const { FakeSocket, sent } = fakeCtrader({
    // A 3-digit symbol (like USD/JPY): distances must be multiples of 100.
    2116: () => [{ payloadType: 2117, payload: { symbol: [{ symbolId: 2, digits: 3, lotSize: 10_000_000, minVolume: 100_000, stepVolume: 100_000 }] } }],
    2127: () => [{ payloadType: 2128, payload: {} }, { event: true, payloadType: 2131, payload: { symbolId: 2, bid: 15_012_300, ask: 15_013_000 } }],
    2106: () => [{ event: true, payloadType: 2126, payload: { executionType: 3, position: { positionId: 43, price: 150.123, tradeData: { volume: 1_200_000 } }, deal: { orderId: 8, executionPrice: 150.123 } } }],
  });
  const original = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  try {
    await ctrader.placeMarketOrder(
      { environment: "practice", accountId: "555", credentials: { accessToken: "user-token" }, fetch },
      order({ brokerSymbol: "2", direction: "BUY", stopLoss: 149.87654, takeProfit: 150.63456 }),
    );
  } finally {
    globalThis.WebSocket = original;
  }
  const newOrder = sent.find((message) => message.payloadType === 2106).payload;
  assert.equal(newOrder.relativeStopLoss % 100, 0);
  assert.equal(newOrder.relativeTakeProfit % 100, 0);
  // Buy at the ask 150.130: stop 0.25346 away → 25,346 → 25,300; target 0.50456 → 50,456 → 50,500.
  assert.deepEqual([newOrder.relativeStopLoss, newOrder.relativeTakeProfit], [25_300, 50_500]);
});

test("planner: a broker price on another scale (points instead of price) places nothing", () => {
  const plan = planBrokerOrder({
    instrument: eurusd,
    signal: { direction: "SELL", stopLoss: 1.1021, takeProfit: null },
    quote: { bid: 10_998, ask: 11_000 },
    balance: 10_000, accountCurrency: "USD", strategyRiskPercent: 1, limits, openPositions: 0, lossToday: 0,
  });
  assert.equal(plan.ok, false);
  assert.match(plan.reason, /different scale/);
});

test("after a fill, a position or confirmation that is slow to appear is read again, not reported as a failed trade", async () => {
  const { positionTiming } = await import("../apps/api/src/lib/brokers/metaapi.ts");
  const { confirmTiming } = await import("../apps/api/src/lib/brokers/dealing-session.ts");
  Object.assign(positionTiming, { delayMs: 1 });
  Object.assign(confirmTiming, { delayMs: 1 });

  // MetaTrader: the position shows on the third read.
  let reads = 0;
  const base = fakeFetch({
    "GET /users/current/accounts/demo1/symbols/EURUSD/specification": { body: { symbol: "EURUSD", contractSize: 100000, minVolume: 0.01, maxVolume: 100, volumeStep: 0.01, digits: 5 } },
    "POST /users/current/accounts/demo1/trade": { body: { numericCode: 10009, stringCode: "TRADE_RETCODE_DONE", orderId: "5", positionId: "55" } },
  });
  const slow = async (url, init) => {
    if (new URL(url).pathname.endsWith("/positions/55")) {
      reads += 1;
      return reads < 3 ? new Response(JSON.stringify({ message: "not found" }), { status: 404 }) : new Response(JSON.stringify({ openPrice: 1.0998, volume: 0.12 }), { status: 200 });
    }
    return base(url, init);
  };
  const filled = await metaapi.placeMarketOrder({ environment: "practice", accountId: "demo1", credentials: { token: "t" }, fetch: slow }, order({ brokerSymbol: "EURUSD" }));
  assert.equal(reads, 3);
  assert.deepEqual({ price: filled.fillPrice, units: filled.filledUnits }, { price: 1.0998, units: 12_000 });

  // Capital.com: the confirmation 404s once, then arrives.
  let confirms = 0;
  const capitalBase = fakeFetch({
    "POST /api/v1/session": capitalSession,
    "GET /api/v1/markets/EURUSD": { body: { instrument: { epic: "EURUSD", lotSize: 1 }, dealingRules: { minDealSize: { value: 100 }, minSizeIncrement: { value: 1 } }, snapshot: { bid: 1.0999, offer: 1.1, marketStatus: "TRADEABLE" } } },
    "POST /api/v1/positions": { body: { dealReference: "o_2" } },
  });
  const capitalSlow = async (url, init) => {
    if (new URL(url).pathname === "/api/v1/confirms/o_2") {
      confirms += 1;
      return confirms < 2 ? new Response(JSON.stringify({ errorCode: "error.not-found.dealReference" }), { status: 404 }) : new Response(JSON.stringify({ dealStatus: "ACCEPTED", affectedDeals: [{ dealId: "P2" }], level: 1.0999, size: 12345 }), { status: 200 });
    }
    return capitalBase(url, init);
  };
  const deal = await capital.placeMarketOrder({ environment: "practice", accountId: "ACC", credentials: { apiKey: "key", identifier: "me@x", password: "pw" }, fetch: capitalSlow }, order({ brokerSymbol: "EURUSD" }));
  assert.equal(confirms, 2);
  assert.equal(deal.positionId, "P2");
});

// ---------------------------------------------------------------- symbol matching on brokers that list shares

test("a market's own name ranks before alternative names that can be stock tickers", () => {
  const gold = requireInstrument("XAU/USD");
  const dow = requireInstrument("US30");
  const order = (instrument, names) => names.filter((name) => brokerSymbolRank(instrument, name) !== null).sort((a, b) => brokerSymbolRank(instrument, a) - brokerSymbolRank(instrument, b));
  assert.deepEqual(order(gold, ["GOLD", "XAUUSDm", "XAUUSD", "EURUSD"]), ["XAUUSD", "XAUUSDm", "GOLD"]);
  assert.deepEqual(order(dow, ["DOW", "US30", "DJ30"]), ["US30", "DJ30", "DOW"]);
  assert.equal(brokerSymbolRank(gold, "EURUSD"), null);
});

test("connecting: a candidate priced like something else (a share ticker) is passed over", async () => {
  // As seen on a MetaTrader demo: GOLD is a share at 39, XAUUSD the metal at 3,713; DOW a share, US30 the index; CL a share near 98 while oil is 78.
  const prices = { XAUUSD: 3713.6, GOLD: 39.1, US30: 48947, DOW: 27.5, CL: 98.75, WTI: 2.1, NVDA: 123.9, EURUSD: 1.0814 };
  const adapter = {
    // Ranked as brokerSymbolRank would: own names 0, other aliases 4.
    symbolCandidates: async () => ({
      "XAU/USD": [{ symbol: "XAUUSD", rank: 0 }, { symbol: "GOLD", rank: 4 }],
      US30: [{ symbol: "DOW", rank: 4 }, { symbol: "US30", rank: 0 }],
      WTI: [{ symbol: "WTI", rank: 0 }, { symbol: "CL", rank: 4 }],
      NVDA: [{ symbol: "NVDA", rank: 0 }],
      "EUR/USD": [{ symbol: "EURUSD", rank: 0 }],
      "USD/NOK": [{ symbol: "USDNOK", rank: 0 }],
    }),
    quote: async (_connection, symbol) => {
      if (!(symbol in prices)) throw new Error("no price");
      return { bid: prices[symbol] * 0.9999, ask: prices[symbol] * 1.0001, time: "" };
    },
  };
  // NVDA's stored close is days old and 21% higher: its own name still matches.
  const references = async () => ({ "XAU/USD": 3713.8, US30: 48936, WTI: 78.57, NVDA: 156.67, "EUR/USD": 1.0814 });
  const map = await resolveSymbolMap(adapter, { environment: "practice", accountId: "a", credentials: {}, fetch }, { references });
  assert.equal(map["XAU/USD"], "XAUUSD");
  assert.equal(map.US30, "US30", "DOW (a share) was passed over for the next candidate");
  assert.equal(map.WTI, undefined, "neither WTI (a share at 2.10) nor CL (a share at 98.75) is oil: left out, not mapped wrong");
  assert.equal(map.NVDA, "NVDA", "its own name on the same scale is kept despite an older stored price");
  assert.equal(map["EUR/USD"], "EURUSD");
  assert.equal(map["USD/NOK"], "USDNOK", "no stored price to compare with: the best candidate is kept");
});

test("connecting: an alternative name is never used unchecked; the time for checks is respected", async () => {
  const adapter = {
    symbolCandidates: async () => ({
      "XAU/USD": [{ symbol: "GOLD", rank: 4 }], // only an alternative name on this server
      "EUR/USD": [{ symbol: "EURUSD", rank: 0 }],
      "GBP/USD": [{ symbol: "GBPUSD", rank: 0 }],
    }),
    quote: async () => { throw new Error("rate limited"); },
  };
  const connection = { environment: "practice", accountId: "a", credentials: {}, fetch };
  // No quotes at all: own names are kept, the alternative name is left out.
  const noQuotes = await resolveSymbolMap(adapter, connection, { references: async () => ({ "XAU/USD": 3713, "EUR/USD": 1.08, "GBP/USD": 1.29 }) });
  assert.deepEqual(noQuotes, { "EUR/USD": "EURUSD", "GBP/USD": "GBPUSD" });

  // Out of time before any check: the same rule, and no broker request is made.
  let quotes = 0;
  const counting = { ...adapter, quote: async () => { quotes += 1; return { bid: 1, ask: 1, time: "" }; } };
  let clock = 0;
  const late = await resolveSymbolMap(counting, connection, { references: async () => ({ "XAU/USD": 3713, "EUR/USD": 1.08, "GBP/USD": 1.29 }), budgetMs: 10, now: () => (clock += 100) });
  assert.deepEqual(late, { "EUR/USD": "EURUSD", "GBP/USD": "GBPUSD" });
  assert.equal(quotes, 0);
});
