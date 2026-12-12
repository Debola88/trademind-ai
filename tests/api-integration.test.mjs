import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as login } from "../apps/web/src/app/api/auth/login/route.ts";
import { POST as logout } from "../apps/web/src/app/api/auth/logout/route.ts";
import { GET as session } from "../apps/web/src/app/api/auth/session/route.ts";
import { POST as signalAnalysis } from "../apps/web/src/app/api/ai/signal-analysis/route.ts";
import { GET as market } from "../apps/web/src/app/api/market/route.ts";
import { POST as ingest } from "../apps/web/src/app/api/market/ingest/route.ts";
import { GET as paperTrades } from "../apps/web/src/app/api/paper-trades/route.ts";

function makeRequest(path, init = {}) {
  return new NextRequest(`http://localhost${path}`, init);
}

test("Next API routes require a signed-in user for protected reads", async () => {
  const marketResponse = await market(makeRequest("/api/market?symbol=EUR%2FUSD"));
  assert.equal(marketResponse.status, 401);

  const tradesResponse = await paperTrades(makeRequest("/api/paper-trades"));
  assert.equal(tradesResponse.status, 401);

  const aiResponse = await signalAnalysis(
    makeRequest("/api/ai/signal-analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(aiResponse.status, 401);

  const sessionResponse = await session(makeRequest("/api/auth/session"));
  assert.equal(sessionResponse.status, 401);
});

test("market route returns a service error when database access is unavailable", async () => {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const response = await market(
      makeRequest("/api/market?symbol=EUR%2FUSD", {
        headers: { cookie: "trademind-auth-session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      }),
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "Authentication is temporarily unavailable.",
    });
  } finally {
    if (previousDatabaseUrl !== undefined) {
      process.env.DATABASE_URL = previousDatabaseUrl;
    }
  }
});

test("login validates fields before attempting database access", async () => {
  const response = await login(
    makeRequest("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "not-an-email", password: "" }),
    }),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "Enter your email and password.",
  });
});

test("Next API routes reject JSON bodies larger than 100 KB", async () => {
  const response = await login(
    makeRequest("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "user@example.com",
        password: "password",
        padding: "x".repeat(101 * 1024),
      }),
    }),
  );
  assert.equal(response.status, 413);
});

test("market ingestion requires configured bearer protection", async () => {
  const previousSecret = process.env.MARKET_DATA_INGEST_SECRET;
  delete process.env.MARKET_DATA_INGEST_SECRET;
  try {
    const response = await ingest(
      makeRequest("/api/market/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "EUR/USD", timeframe: "1h" }),
      }),
    );
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /MARKET_DATA_INGEST_SECRET/);
  } finally {
    if (previousSecret !== undefined) {
      process.env.MARKET_DATA_INGEST_SECRET = previousSecret;
    }
  }
});

test("logout clears the session cookie even when no session is present", async () => {
  const response = await logout(
    makeRequest("/api/auth/logout", { method: "POST" }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.match(response.headers.get("set-cookie") ?? "", /trademind-auth-session=/);
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/);
});

test("paid AI reviews are off unless switched on", async () => {
  const { isEnabled } = await import("../packages/shared/src/flags.mjs");
  assert.equal(isEnabled("aiReviews", {}), false, "off by default: no AI calls, no tokens spent");
  assert.equal(isEnabled("aiReviews", { NEXT_PUBLIC_AI_REVIEWS_ENABLED: "true" }), true);
});
