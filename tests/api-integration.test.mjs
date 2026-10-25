import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { app } from "../apps/api/src/app.ts";

const server = createServer(app);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (!address || typeof address === "string") {
  throw new Error("Unable to start the API integration test server.");
}
const baseUrl = `http://127.0.0.1:${address.port}`;

test.after(() => {
  server.close();
});

test("Express API reports health and returns a JSON 404 for unknown routes", async () => {
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const missing = await fetch(`${baseUrl}/api/not-found`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "API route not found." });
});

test("market and paper-trade user routes require a signed-in session", async () => {
  const market = await fetch(`${baseUrl}/api/market?symbol=EUR%2FUSD`);
  assert.equal(market.status, 401);

  const trades = await fetch(`${baseUrl}/api/paper-trades`);
  assert.equal(trades.status, 401);

  const ai = await fetch(`${baseUrl}/api/ai/signal-analysis`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(ai.status, 401);
});

test("login validates fields before attempting database access", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "not-an-email", password: "" }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "Enter your email and password.",
  });
});

test("market ingestion remains bearer protected and reports missing configuration", async () => {
  const previousSecret = process.env.MARKET_DATA_INGEST_SECRET;
  delete process.env.MARKET_DATA_INGEST_SECRET;
  try {
    const response = await fetch(`${baseUrl}/api/market/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "EUR/USD", timeframe: "1h" }),
    });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /MARKET_DATA_INGEST_SECRET/);
  } finally {
    if (previousSecret !== undefined) {
      process.env.MARKET_DATA_INGEST_SECRET = previousSecret;
    }
  }
});

test("logout clears the session cookie even when no session is present", async () => {
  const response = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.match(response.headers.get("set-cookie") ?? "", /trademind-auth-session=/);
  assert.match(
    response.headers.get("set-cookie") ?? "",
    /Expires=Thu, 01 Jan 1970 00:00:00 GMT/,
  );
});
