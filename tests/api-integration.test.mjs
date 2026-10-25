import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { NextRequest } = await import(
  pathToFileURL(require.resolve("next/server")).href
);
const buildRoot = process.env.TRADEMIND_TEST_BUILD_DIR;
const ingestRoute = await import(
  pathToFileURL(path.join(buildRoot, "app-api-market-ingest-route.mjs"))
);
const paperRoute = await import(
  pathToFileURL(path.join(buildRoot, "app-api-paper-trades-route.mjs"))
);
const paperAutoRoute = await import(
  pathToFileURL(path.join(buildRoot, "app-api-paper-trades-auto-route.mjs"))
);
const logoutRoute = await import(
  pathToFileURL(path.join(buildRoot, "app-api-auth-logout-route.mjs"))
);
const ingestStore = await import(
  pathToFileURL(path.join(buildRoot, "mock-market-ingest-store.mjs"))
);
const paperStore = await import(
  pathToFileURL(path.join(buildRoot, "mock-paper-trade-store.mjs"))
);
const fakeDatabase = await import(
  pathToFileURL(path.join(buildRoot, "mock-database.mjs"))
);
const paperTradeStore = await import(
  pathToFileURL(path.join(buildRoot, "lib-paper-trade-store.mjs"))
);
const mockAuth = await import(
  pathToFileURL(path.join(buildRoot, "mock-auth.mjs"))
);

function request(url, body, { method = "POST", headers = {} } = {}) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("ingestion API enforces bounded refresh and backfill request limits", async () => {
  process.env.MARKET_DATA_INGEST_SECRET = "test-ingestion-secret";
  process.env.TIINGO_API_KEY = "test-provider-key";
  ingestStore.resetIngestionMock();

  const post = (body) =>
    ingestRoute.POST(
      request(
        "/api/market/ingest",
        body,
        { headers: { authorization: "Bearer test-ingestion-secret" } },
      ),
    );

  for (const count of [0, 501]) {
    const response = await post({
      symbol: "EUR/USD",
      timeframe: "1h",
      mode: "refresh",
      count,
    });
    assert.equal(response.status, 400);
  }
  for (const count of [1, 500]) {
    const response = await post({
      symbol: "EUR/USD",
      timeframe: "1h",
      mode: "refresh",
      count,
    });
    assert.equal(response.status, 200);
  }

  for (const count of [1_999, 20_001]) {
    const response = await post({
      symbol: "EUR/USD",
      timeframe: "1h",
      mode: "backfill",
      count,
    });
    assert.equal(response.status, 400);
  }
  for (const count of [2_000, 20_000]) {
    const response = await post({
      symbol: "GBP/USD",
      timeframe: "1h",
      mode: "backfill",
      count,
    });
    assert.equal(response.status, 200);
  }
  const defaultRefresh = await post({ symbol: "USD/JPY", timeframe: "1h" });
  assert.equal(defaultRefresh.status, 200);
  assert.deepEqual(
    ingestStore.ingestionCalls().map((call) => call.count),
    [1, 500, 2_000, 20_000, 10],
  );
});

test("paper-trade API validates risk, persists, reads, journals, and manually closes trades", async () => {
  process.env.MARKET_DATA_INGEST_SECRET = "test-ingestion-secret";
  process.env.PAPER_ACCOUNT_BALANCE_USD = "10000";
  process.env.PAPER_MAX_RISK_PERCENT = "1";
  mockAuth.setTestAuthenticatedUser({
    id: "66949a73-08c2-4e6c-b599-e5ef05a82cf7",
    email: "test@example.com",
  });
  paperStore.resetPaperTradeStore();

  const post = (body) => paperRoute.POST(request("/api/paper-trades", body));
  const invalidLevels = await post({
    symbol: "EUR/USD",
    side: "Long",
    sizeLots: 0.1,
    entry: 1.1,
    stop: 1.101,
    target: 1.102,
  });
  assert.equal(invalidLevels.status, 400);

  const overLimit = await post({
    symbol: "EUR/USD",
    side: "Long",
    sizeLots: 1,
    entry: 1.1,
    stop: 1.098,
    target: 1.104,
  });
  assert.equal(overLimit.status, 400);
  assert.match((await overLimit.json()).error, /above the configured paper-trade limit/);
  assert.equal(paperStore.paperTradeRows().length, 0);

  const created = await post({
    symbol: "EUR/USD",
    side: "Long",
    sizeLots: 1,
    entry: 1.1,
    stop: 1.099,
    target: 1.102,
  });
  assert.equal(created.status, 201);
  const createdPayload = await created.json();
  assert.equal(createdPayload.trades.length, 1);
  assert.equal(createdPayload.riskPolicy.maxRiskUsd, 100);
  assert.equal(createdPayload.trades[0].status, "OPEN");
  const loaded = await paperRoute.GET(
    request("/api/paper-trades", undefined, {
      method: "GET",
    }),
  );
  assert.equal(loaded.status, 200);
  assert.equal((await loaded.json()).trades[0].id, createdPayload.trades[0].id);

  const journal = await paperRoute.PATCH(
    request(
      "/api/paper-trades",
      { id: createdPayload.trades[0].id, action: "journal", journal: "API lifecycle test" },
      { method: "PATCH" },
    ),
  );
  assert.equal(journal.status, 200);
  assert.equal((await journal.json()).trades[0].journal, "API lifecycle test");

  const closed = await paperRoute.PATCH(
    request(
      "/api/paper-trades",
      { id: createdPayload.trades[0].id, action: "close" },
      { method: "PATCH" },
    ),
  );
  assert.equal(closed.status, 200);
  assert.equal((await closed.json()).trades[0].status, "CLOSED");
});

test("paper-trade API rejects requests without an authenticated user", async () => {
  mockAuth.setTestAuthenticatedUser(null);
  const response = await paperRoute.GET(
    request("/api/paper-trades", undefined, { method: "GET" }),
  );
  assert.equal(response.status, 401);
  mockAuth.setTestAuthenticatedUser({
    id: "66949a73-08c2-4e6c-b599-e5ef05a82cf7",
    email: "test@example.com",
  });
});

test("logout revokes the current session and clears its cookie", async () => {
  mockAuth.resetMockAuth();
  const token = "a".repeat(43);
  const response = await logoutRoute.POST(
    request("/api/auth/logout", undefined, {
      method: "POST",
      headers: { cookie: `trademind-auth-session=${token}` },
    }),
  );

  assert.equal(response.status, 200);
  assert.equal(mockAuth.lastRevokedToken(), token);
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/);
});

test("paper-trade store inserts, manually closes, and candle-settles trades", async () => {
  const sessionId = "40fd20f6-bc77-4d74-987e-d3a8ddfef6af";
  const tradeId = "e07cfb5b-20c6-4b29-8e5d-2176e5201e9c";
  const candleTime = new Date("2026-10-18T06:00:00.000Z");
  const trade = {
    id: tradeId,
    session_id: sessionId,
    symbol: "EUR/USD",
    side: "Long",
    size_lots: "0.1",
    entry_price: "1.1",
    stop_price: "1.099",
    target_price: "1.102",
    current_price: "1.1",
    status: "OPEN",
    opened_at: new Date("2026-10-18T05:00:00.000Z"),
    closed_at: null,
    close_price: null,
    pnl_usd: "0",
    journal: "",
    last_candle_time: new Date("2026-10-18T05:00:00.000Z"),
  };
  fakeDatabase.configureFakeDatabase({
    trades: [trade],
    candles: [
      {
        candle_time: candleTime,
        open: "1.1",
        high: "1.101",
        low: "1.098",
        close: "1.1005",
      },
    ],
  });
  await paperTradeStore.createPaperTrade(sessionId, {
    symbol: "EUR/USD",
    side: "Long",
    sizeLots: 0.1,
    entry: 1.1,
    stop: 1.099,
    target: 1.102,
  });
  assert.ok(
    fakeDatabase
      .fakeDatabaseQueries()
      .some(({ sql }) => sql.includes("INSERT INTO paper_trades")),
  );

  const settled = await paperTradeStore.listPaperTrades(sessionId);
  assert.equal(settled[0].status, "CLOSED");
  assert.equal(settled[0].close_price, "1.099");
  assert.equal(settled[0].closed_at.toISOString(), "2026-10-18T07:00:00.000Z");
  assert.equal(settled[0].last_candle_time.toISOString(), candleTime.toISOString());
  const settlementUpdate = fakeDatabase
    .fakeDatabaseQueries()
    .find(({ sql }) => sql.includes("closed_at = $3::timestamptz + interval '1 hour'"));
  assert.ok(settlementUpdate);

  const targetTrade = {
    ...trade,
    id: "cb2d3bc3-ed1d-42cb-900b-26114ed532fd",
    last_candle_time: new Date("2026-10-18T05:00:00.000Z"),
    status: "OPEN",
  };
  fakeDatabase.configureFakeDatabase({
    trades: [targetTrade],
    candles: [
      {
        candle_time: candleTime,
        open: "1.1",
        high: "1.103",
        low: "1.100",
        close: "1.101",
      },
    ],
  });
  const targetSettled = await paperTradeStore.listPaperTrades(sessionId);
  assert.equal(targetSettled[0].status, "CLOSED");
  assert.equal(targetSettled[0].close_price, "1.102");
  assert.equal(targetSettled[0].closed_at.toISOString(), "2026-10-18T07:00:00.000Z");
  assert.equal(targetSettled[0].last_candle_time.toISOString(), candleTime.toISOString());

  const manualTrade = {
    ...trade,
    id: "94c31e3d-5f66-4adf-aefa-58c3f17d6f1c",
    last_candle_time: new Date("2026-10-18T06:00:00.000Z"),
    current_price: "1.1005",
    status: "OPEN",
  };
  fakeDatabase.configureFakeDatabase({ trades: [manualTrade] });
  assert.equal(await paperTradeStore.closePaperTrade(sessionId, manualTrade.id), true);
  const manualUpdate = fakeDatabase
    .fakeDatabaseQueries()
    .find(({ sql }) => sql.includes("closed_at = now()"));
  assert.ok(manualUpdate);
  assert.equal(manualUpdate.values[0], 1.1005);
});

test("paper-trades auto forward test endpoint requires authorization and executes sync", async () => {
  const previousSecret = process.env.MARKET_DATA_INGEST_SECRET;
  try {
    delete process.env.MARKET_DATA_INGEST_SECRET;
    const unconfigured = await paperAutoRoute.POST(
      request("/api/paper-trades/auto", {}),
    );
    assert.equal(unconfigured.status, 503);

    process.env.MARKET_DATA_INGEST_SECRET = "correct-ingest-secret";

    const unauthorized = await paperAutoRoute.POST(
      request(
        "/api/paper-trades/auto",
        {},
        { headers: { authorization: "Bearer wrong-secret" } },
      ),
    );
    assert.equal(unauthorized.status, 401);

    const authorized = await paperAutoRoute.POST(
      request(
        "/api/paper-trades/auto",
        {},
        { headers: { authorization: "Bearer correct-ingest-secret" } },
      ),
    );
    assert.equal(authorized.status, 200);
    const body = await authorized.json();
    assert.equal(body.success, true);
    assert.equal(typeof body.settledTrades, "number");
    assert.equal(typeof body.newTrades, "number");
  } finally {
    if (previousSecret !== undefined) {
      process.env.MARKET_DATA_INGEST_SECRET = previousSecret;
    } else {
      delete process.env.MARKET_DATA_INGEST_SECRET;
    }
  }
});
