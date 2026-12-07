import assert from "node:assert/strict";
import test from "node:test";
import { appCredentials, ctrader, refreshAccessToken } from "../apps/api/src/lib/brokers/ctrader.ts";
import { brokerCatalog } from "../apps/api/src/lib/brokers/registry.ts";
import { oandaDataAccountId } from "../apps/api/src/lib/market-data/oanda-candles.mjs";

// Brokers must be connectable with nothing set up by the site owner: each
// trader brings their own credentials, and accounts are found from them.

function withEnv(values, work) {
  const saved = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    const result = work();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}
const noPlatformApp = { CTRADER_CLIENT_ID: undefined, CTRADER_CLIENT_SECRET: undefined };

// ---------------------------------------------------------------- catalog

test("every broker can be connected with no site-owner settings", () =>
  withEnv(noPlatformApp, () => {
    const catalog = brokerCatalog();
    assert.deepEqual(catalog.map((item) => item.id).sort(), ["capital", "ctrader", "ig", "metaapi", "oanda"]);
    for (const item of catalog) {
      assert.equal(item.available, true, `${item.id} is offered`);
      assert.equal(item.oauth, false, `${item.id} has no one-click sign-in without a platform app`);
      assert.ok(item.fields.length > 0, `${item.id} has fields for the trader to fill in`);
      assert.ok(item.fields.some((field) => !field.optional), `${item.id} asks for at least one detail`);
      for (const field of item.fields) assert.ok(field.help.trim().length > 0, `${item.id}.${field.name} has help text`);
    }
    const ctraderFields = catalog.find((item) => item.id === "ctrader").fields;
    assert.deepEqual(ctraderFields.map((field) => [field.name, field.secret, Boolean(field.optional)]), [
      ["clientId", false, false],
      ["clientSecret", true, false],
      ["accessToken", true, false],
      ["refreshToken", true, true],
    ]);
  }));

test("with a platform cTrader app, one-click sign-in is offered as well", () =>
  withEnv({ CTRADER_CLIENT_ID: "platform-app", CTRADER_CLIENT_SECRET: "platform-secret" }, () => {
    const item = brokerCatalog().find((broker) => broker.id === "ctrader");
    assert.equal(item.oauth, true);
    assert.equal(item.available, true);
    assert.ok(item.fields.length > 0, "the trader can still use their own app");
  }));

// ---------------------------------------------------------------- cTrader app

test("a trader's own cTrader app is used before the platform's", () =>
  withEnv({ CTRADER_CLIENT_ID: "platform-app", CTRADER_CLIENT_SECRET: "platform-secret" }, () => {
    assert.deepEqual(appCredentials({ clientId: "mine", clientSecret: "my-secret", accessToken: "t" }), { clientId: "mine", clientSecret: "my-secret" });
    // Tokens from the one-click sign-in carry no app details: the platform app applies.
    assert.deepEqual(appCredentials({ accessToken: "t" }), { clientId: "platform-app", clientSecret: "platform-secret" });
    // Half an app is not an app.
    assert.deepEqual(appCredentials({ clientId: "mine" }), { clientId: "platform-app", clientSecret: "platform-secret" });
  }));

test("without any cTrader app, the trader is told what to enter", () =>
  withEnv(noPlatformApp, () => {
    assert.throws(() => appCredentials({ accessToken: "t" }), (error) => error.code === "auth" && /Client ID and Client Secret/.test(error.message));
  }));

function tokenEndpoint(reply, status = 200) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(new URL(url));
    return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } });
  };
  return { calls, fetchImpl };
}

test("an expired cTrader token is renewed with the trader's own app", async () => {
  const { calls, fetchImpl } = tokenEndpoint({ accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 2_628_000 });
  const renewed = await withEnv(noPlatformApp, () =>
    refreshAccessToken({ clientId: "mine", clientSecret: "my-secret", accessToken: "old", refreshToken: "old-refresh" }, fetchImpl),
  );
  assert.deepEqual(renewed, { clientId: "mine", clientSecret: "my-secret", accessToken: "new-access", refreshToken: "new-refresh" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].origin + calls[0].pathname, "https://openapi.ctrader.com/apps/token");
  assert.deepEqual(Object.fromEntries(calls[0].searchParams), {
    grant_type: "refresh_token",
    refresh_token: "old-refresh",
    client_id: "mine",
    client_secret: "my-secret",
  });
});

test("a refresh that returns no new refresh token keeps the old one", async () => {
  const { fetchImpl } = tokenEndpoint({ access_token: "new-access" });
  const renewed = await refreshAccessToken({ clientId: "mine", clientSecret: "s", accessToken: "old", refreshToken: "keep-me" }, fetchImpl);
  assert.equal(renewed.accessToken, "new-access");
  assert.equal(renewed.refreshToken, "keep-me");
});

test("a refused or impossible renewal asks the trader to reconnect", async () => {
  const refused = tokenEndpoint({ errorCode: "ACCESS_DENIED" }, 400);
  await assert.rejects(
    refreshAccessToken({ clientId: "mine", clientSecret: "s", refreshToken: "r" }, refused.fetchImpl),
    (error) => error.code === "auth" && /ACCESS_DENIED/.test(error.message) && /Reconnect/.test(error.message),
  );
  await assert.rejects(refreshAccessToken({ clientId: "mine", clientSecret: "s", accessToken: "a" }, refused.fetchImpl), (error) => error.code === "auth");
  assert.equal(refused.calls.length, 1, "no request without a refresh token");
  const offline = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(refreshAccessToken({ clientId: "m", clientSecret: "s", refreshToken: "r" }, offline), (error) => error.code === "unavailable" && error.retryable);
});

// A stand-in for cTrader's WebSocket that rejects an expired access token.
function fakeCtrader({ validToken }) {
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
      let reply = { payloadType: message.payloadType + 1, payload: {} };
      if (message.payloadType === 2102 && message.payload.accessToken !== validToken) {
        reply = { payloadType: 2142, payload: { errorCode: "CH_ACCESS_TOKEN_INVALID", description: "Access token expired" } };
      }
      if (message.payloadType === 2121) {
        reply = { payloadType: 2122, payload: { trader: { balance: 1_000_000, moneyDigits: 2, depositAssetId: 1 } } };
      }
      setTimeout(() => this.emit("message", { data: JSON.stringify({ ...reply, clientMsgId: message.clientMsgId }) }), 0);
    }
    close() {}
  }
  return { FakeSocket, sent };
}

async function withFakeSocket(FakeSocket, work) {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  try {
    return await work();
  } finally {
    globalThis.WebSocket = original;
  }
}

test("when cTrader rejects the token mid-use, it is renewed, saved, and the call carries on", async () => {
  const { FakeSocket, sent } = fakeCtrader({ validToken: "new-access" });
  const { calls, fetchImpl } = tokenEndpoint({ accessToken: "new-access", refreshToken: "new-refresh" });
  const saved = [];
  const connection = {
    environment: "practice",
    accountId: "555",
    credentials: { clientId: "mine", clientSecret: "my-secret", accessToken: "expired", refreshToken: "old-refresh" },
    fetch: fetchImpl,
    onCredentialsChanged: async (credentials) => void saved.push(credentials),
  };
  await withEnv(noPlatformApp, () => withFakeSocket(FakeSocket, () => ctrader.account(connection).catch(() => null)));

  assert.equal(calls.length, 1, "one renewal");
  assert.deepEqual(saved, [{ clientId: "mine", clientSecret: "my-secret", accessToken: "new-access", refreshToken: "new-refresh" }]);
  assert.equal(connection.credentials.accessToken, "new-access", "later calls on this connection use the new token");
  // The session signed in with the trader's own app, then tried the account twice.
  assert.deepEqual(sent[0], { clientMsgId: sent[0].clientMsgId, payloadType: 2100, payload: { clientId: "mine", clientSecret: "my-secret" } });
  const accountSignIns = sent.filter((message) => message.payloadType === 2102).map((message) => message.payload.accessToken);
  assert.deepEqual(accountSignIns, ["expired", "new-access"]);
});

test("without a refresh token, an expired cTrader token is reported, not retried", async () => {
  const { FakeSocket, sent } = fakeCtrader({ validToken: "new-access" });
  const { calls, fetchImpl } = tokenEndpoint({ accessToken: "new-access" });
  const connection = {
    environment: "practice",
    accountId: "555",
    credentials: { clientId: "mine", clientSecret: "my-secret", accessToken: "expired" },
    fetch: fetchImpl,
  };
  await withEnv(noPlatformApp, () =>
    withFakeSocket(FakeSocket, () => assert.rejects(ctrader.account(connection), (error) => error.code === "auth")),
  );
  assert.equal(calls.length, 0);
  assert.equal(sent.filter((message) => message.payloadType === 2102).length, 1);
});

// ---------------------------------------------------------------- OANDA data account

function oandaAccounts(accounts, status = 200) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify(status === 200 ? { accounts } : { errorMessage: "Insufficient authorization" }), { status });
  };
  return { calls, fetchImpl };
}
const dataConfig = (overrides = {}) => ({ token: `token-${Math.random()}`, environment: "practice", host: "https://api-fxpractice.oanda.com", accountId: null, ...overrides });

test("the OANDA data account is found from the token when it is not configured", async () => {
  const { calls, fetchImpl } = oandaAccounts([{ id: "101-004-1234567-001" }, { id: "101-004-1234567-002" }]);
  const config = dataConfig();
  assert.equal(await oandaDataAccountId(config, fetchImpl), "101-004-1234567-001");
  assert.equal(await oandaDataAccountId(config, fetchImpl), "101-004-1234567-001");
  assert.equal(calls.length, 1, "looked up once, then remembered");
  assert.equal(calls[0], "https://api-fxpractice.oanda.com/v3/accounts");
});

test("a configured OANDA data account is used as is, without a lookup", async () => {
  const { calls, fetchImpl } = oandaAccounts([{ id: "other" }]);
  assert.equal(await oandaDataAccountId(dataConfig({ accountId: "101-configured" }), fetchImpl), "101-configured");
  assert.equal(calls.length, 0);
});

test("a failed OANDA lookup explains itself and is tried again next time", async () => {
  const config = dataConfig();
  const empty = oandaAccounts([]);
  await assert.rejects(oandaDataAccountId(config, empty.fetchImpl), /no account.*OANDA_DATA_ACCOUNT_ID/);
  const refused = oandaAccounts([], 401);
  await assert.rejects(oandaDataAccountId(config, refused.fetchImpl), /HTTP 401/);
  const working = oandaAccounts([{ id: "101-later" }]);
  assert.equal(await oandaDataAccountId(config, working.fetchImpl), "101-later");
});
