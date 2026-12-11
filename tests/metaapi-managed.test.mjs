import assert from "node:assert/strict";
import test from "node:test";

process.env.METAAPI_TOKEN = "platform-token";
process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const {
  ManagedAccountError,
  cancelManagedAccount,
  cleanupManagedAccounts,
  managedAccountStatus,
  readyManagedAccount,
  retryAfterSeconds,
  startManagedAccount,
  instanceTag,
} = await import("../apps/api/src/lib/brokers/metaapi-managed.ts");
const { tokenFor } = await import("../apps/api/src/lib/brokers/metaapi.ts");

const USER = "11111111-1111-1111-1111-111111111111";

/** Just enough of the two tables. */
function fakeDb() {
  const state = { accounts: [], failures: [] };
  return {
    state,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      if (text.startsWith("SELECT m.metaapi_account_id, m.details_hash")) {
        const row = state.accounts.find((a) => a.user_id === params[0] && a.platform === params[1] && a.login === params[2] && a.server.toLowerCase() === params[3].toLowerCase() && !a.removed_at);
        return { rows: row ? [{ ...row, connected: Boolean(row.connected) }] : [] };
      }
      if (text.startsWith("SELECT EXISTS (")) {
        const row = state.accounts.find((a) => a.metaapi_account_id === params[0]);
        return { rows: row ? [{ connected: Boolean(row.connected) }] : [] };
      }
      if (text.startsWith("SELECT COUNT(*)::text AS count FROM metaapi_managed_accounts")) {
        return { rows: [{ count: String(state.accounts.filter((a) => a.user_id === params[0] && !a.removed_at).length) }] };
      }
      if (text.startsWith("SELECT code, (EXTRACT(EPOCH")) {
        const row = state.failures.find((f) => f.attempt_hash === params[0]);
        return { rows: row ? [{ code: row.code, hours: String(row.hours ?? 0) }] : [] };
      }
      if (text.startsWith("SELECT COUNT(*)::text AS count FROM metaapi_failed_attempts")) {
        return { rows: [{ count: String(state.failures.filter((f) => f.user_id === params[0]).length) }] };
      }
      if (text.startsWith("INSERT INTO metaapi_managed_accounts")) {
        state.accounts.push({ metaapi_account_id: params[0], user_id: params[1], environment: params[2], platform: params[3], login: params[4], server: params[5], details_hash: params[6], region: null, connection_id: null, removed_at: null });
        return { rows: [] };
      }
      if (text.startsWith("INSERT INTO metaapi_failed_attempts")) {
        state.failures.push({ attempt_hash: params[0], user_id: params[1], code: params[2] });
        return { rows: [] };
      }
      if (text.startsWith("SELECT * FROM metaapi_managed_accounts WHERE metaapi_account_id = $1 AND user_id = $2")) {
        return { rows: state.accounts.filter((a) => a.metaapi_account_id === params[0] && a.user_id === params[1] && !a.removed_at) };
      }
      if (text.startsWith("UPDATE metaapi_managed_accounts SET region")) {
        state.accounts.find((a) => a.metaapi_account_id === params[0]).region = params[1];
        return { rows: [] };
      }
      if (text.startsWith("UPDATE metaapi_managed_accounts SET removed_at")) {
        state.accounts.find((a) => a.metaapi_account_id === params[0]).removed_at = new Date();
        return { rows: [] };
      }
      if (text.startsWith("SELECT m.metaapi_account_id FROM metaapi_managed_accounts AS m")) {
        return { rows: state.accounts.filter((a) => !a.removed_at && (a.user_id === null || a.stale)) };
      }
      if (text.startsWith("DELETE FROM metaapi_failed_attempts")) return { rows: [] };
      throw new Error(`Unexpected query: ${text.slice(0, 100)}`);
    },
  };
}

/** Answers MetaApi requests by "METHOD /path"; records every request. */
function fakeMetaApi(routes) {
  const requests = [];
  const impl = async (url, init = {}) => {
    const parsed = new URL(url);
    const key = `${init.method ?? "GET"} ${parsed.pathname}`;
    requests.push({ key, host: parsed.host, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined });
    let route = routes[key];
    if (Array.isArray(route)) route = route.length > 1 ? route.shift() : route[0];
    if (!route) return new Response(JSON.stringify({ message: `no route ${key}` }), { status: 404 });
    return new Response(route.status === 204 ? null : JSON.stringify(route.body ?? {}), { status: route.status ?? 200, headers: route.headers ?? {} });
  };
  impl.requests = requests;
  return impl;
}

const input = (overrides = {}) => ({ platform: "mt5", server: "Exness-MT5Trial8", login: "81234567", password: "secret-pass", environment: "practice", ...overrides });

test("adding an account sends the login to MetaApi on the site's token and records it; the password is not stored", async () => {
  const db = fakeDb();
  const api = fakeMetaApi({ "POST /users/current/accounts": { status: 201, body: { id: "acc123456", state: "DEPLOYED" } } });
  const result = await startManagedAccount(db, USER, input({ brokerName: "Exness" }), api);
  assert.deepEqual(result, { status: "created", accountId: "acc123456" });
  const sent = api.requests[0];
  assert.equal(sent.headers["auth-token"], "platform-token");
  assert.ok(sent.body.tags.includes(instanceTag()), "tagged with this database, for safe cleanup");
  assert.match(sent.headers["transaction-id"], /^[a-f0-9]{32}$/);
  assert.deepEqual({ login: sent.body.login, server: sent.body.server, platform: sent.body.platform, type: sent.body.type, keywords: sent.body.keywords }, { login: "81234567", server: "Exness-MT5Trial8", platform: "mt5", type: "cloud-g2", keywords: ["Exness"] });
  assert.equal(db.state.accounts.length, 1);
  assert.ok(!JSON.stringify(db.state).includes("secret-pass"), "the password is never stored");

  // Trying again with the same details reuses it instead of adding (and paying for) another.
  const again = await startManagedAccount(db, USER, input(), fakeMetaApi({}));
  assert.deepEqual(again, { status: "created", accountId: "acc123456" });

  // A corrected password replaces the unfinished account, which could never sign in.
  const replace = fakeMetaApi({
    "DELETE /users/current/accounts/acc123456": { status: 204 },
    "POST /users/current/accounts": { status: 201, body: { id: "acc777777" } },
  });
  const corrected = await startManagedAccount(db, USER, input({ password: "the-right-one" }), replace);
  assert.deepEqual(corrected, { status: "created", accountId: "acc777777" });
  assert.ok(db.state.accounts[0].removed_at, "the old account was deleted at MetaApi");

  // Once connected, adding the same MT account again is refused.
  db.state.accounts[1].connected = true;
  await assert.rejects(startManagedAccount(db, USER, input({ password: "the-right-one" }), fakeMetaApi({})), (error) => error.code === "already_connected");
});

test("202 while MetaApi detects the broker: the caller is told to retry with the same transaction id", async () => {
  const api = fakeMetaApi({ "POST /users/current/accounts": { status: 202, body: { error: "AcceptedError" }, headers: { "retry-after": "30" } } });
  const result = await startManagedAccount(fakeDb(), USER, input({ transactionId: "a".repeat(32) }), api);
  assert.deepEqual(result, { status: "pending", transactionId: "a".repeat(32), retryAfterSeconds: 30 });
  assert.equal(api.requests[0].headers["transaction-id"], "a".repeat(32));
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(retryAfterSeconds(new Date(now + 45_000).toUTCString(), now), 45);
  assert.equal(retryAfterSeconds(null), 60);
});

test("a wrong password is explained, recorded, and the same details are not sent to MetaApi again", async () => {
  const db = fakeDb();
  const api = fakeMetaApi({ "POST /users/current/accounts": { status: 400, body: { error: "ValidationError", details: "E_AUTH" } } });
  await assert.rejects(startManagedAccount(db, USER, input(), api), (error) => error instanceof ManagedAccountError && error.code === "E_AUTH" && /investor password/.test(error.message));
  assert.equal(db.state.failures.length, 1);
  assert.ok(!db.state.failures[0].attempt_hash.includes("secret-pass"));

  await assert.rejects(startManagedAccount(db, USER, input(), api), (error) => error.code === "E_AUTH" && error.status === 409);
  assert.equal(api.requests.length, 1, "the repeat never reached MetaApi");

  // A different password is a new attempt.
  await assert.rejects(startManagedAccount(db, USER, input({ password: "other" }), api), (error) => error.status === 400);
  assert.equal(api.requests.length, 2);
});

test("an unknown server comes back with MetaApi's suggestions", async () => {
  const api = fakeMetaApi({
    "POST /users/current/accounts": { status: 400, body: { error: "ValidationError", details: { code: "E_SRV_NOT_FOUND", serversByBrokers: { "Exness Technologies Ltd": ["Exness-MT5Trial8", "Exness-MT5Real8"] } } } },
  });
  await assert.rejects(startManagedAccount(fakeDb(), USER, input({ server: "Exnes-Trial" }), api), (error) => error.code === "E_SRV_NOT_FOUND" && error.servers.includes("Exness-MT5Trial8"));
});

test("limits: accounts per trader and failures per hour", async () => {
  const db = fakeDb();
  for (const id of ["a1aaaaaa", "a2aaaaaa", "a3aaaaaa"]) db.state.accounts.push({ metaapi_account_id: id, user_id: USER, platform: "mt5", login: id, server: "x", removed_at: null });
  await assert.rejects(startManagedAccount(db, USER, input(), fakeMetaApi({})), (error) => error.code === "limit");

  const busy = fakeDb();
  for (let index = 0; index < 5; index += 1) busy.state.failures.push({ attempt_hash: `h${index}`, user_id: USER, code: "E_AUTH" });
  await assert.rejects(startManagedAccount(busy, USER, input(), fakeMetaApi({})), (error) => error.code === "rate_limited");
});

test("bad input never reaches MetaApi", async () => {
  const api = fakeMetaApi({});
  await assert.rejects(startManagedAccount(fakeDb(), USER, input({ login: "abc" }), api), (error) => error.code === "login");
  await assert.rejects(startManagedAccount(fakeDb(), USER, input({ platform: "mt6" }), api), (error) => error.code === "platform");
  await assert.rejects(startManagedAccount(fakeDb(), USER, input({ server: " " }), api), (error) => error.code === "server");
  assert.equal(api.requests.length, 0);
});

test("status: deploys an undeployed account, waits for the broker, then reports the balance", async () => {
  const db = fakeDb();
  db.state.accounts.push({ metaapi_account_id: "acc123456", user_id: USER, environment: "practice", platform: "mt5", login: "81234567", server: "Exness-MT5Trial8", region: null, connection_id: null, removed_at: null });
  const api = fakeMetaApi({
    "GET /users/current/accounts/acc123456": [
      { body: { state: "UNDEPLOYED" } },
      { body: { state: "DEPLOYED", connectionStatus: "DISCONNECTED" } },
      { body: { state: "DEPLOYED", connectionStatus: "CONNECTED", region: "london" } },
    ],
    "POST /users/current/accounts/acc123456/deploy": { status: 204 },
    "GET /users/current/accounts/acc123456/account-information": { body: { balance: 1000, currency: "USD", type: "ACCOUNT_TRADE_MODE_DEMO" } },
  });
  assert.deepEqual(await managedAccountStatus(db, USER, "acc123456", api), { status: "deploying" });
  assert.ok(api.requests.some((request) => request.key === "POST /users/current/accounts/acc123456/deploy"));
  assert.deepEqual(await managedAccountStatus(db, USER, "acc123456", api), { status: "connecting" });
  const ready = await managedAccountStatus(db, USER, "acc123456", api);
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.account, { login: "81234567", server: "Exness-MT5Trial8", currency: "USD", balance: 1000, demo: true });
  assert.equal(api.requests.at(-1).host, "mt-client-api-v1.london.agiliumtrade.ai");

  // Someone else's account is not visible.
  await assert.rejects(managedAccountStatus(db, "22222222-2222-2222-2222-222222222222", "acc123456", api), (error) => error.code === "not_found");
});

test("finishing refuses a real account on Practice (kept, to switch and retry) and a cent account (removed)", async () => {
  for (const [info, code, removed] of [[{ balance: 1000, currency: "USD", type: "ACCOUNT_TRADE_MODE_REAL" }, "environment", false], [{ balance: 100000, currency: "USC", type: "ACCOUNT_TRADE_MODE_DEMO" }, "cent", true]]) {
    const db = fakeDb();
    db.state.accounts.push({ metaapi_account_id: "acc123456", user_id: USER, environment: "practice", platform: "mt5", login: "1", server: "s", region: "london", connection_id: null, removed_at: null });
    const api = fakeMetaApi({
      "GET /users/current/accounts/acc123456": { body: { state: "DEPLOYED", connectionStatus: "CONNECTED", region: "london" } },
      "GET /users/current/accounts/acc123456/account-information": { body: info },
      "DELETE /users/current/accounts/acc123456": { status: 204 },
    });
    await assert.rejects(readyManagedAccount(db, USER, "acc123456", "practice", api), (error) => error.code === code);
    assert.equal(Boolean(db.state.accounts[0].removed_at), removed, `${code}: removed ${removed}`);
    assert.equal(api.requests.some((request) => request.key === "DELETE /users/current/accounts/acc123456"), removed);
  }
});

test("a ready practice account becomes credentials that hold no token or password", async () => {
  const db = fakeDb();
  db.state.accounts.push({ metaapi_account_id: "acc123456", user_id: USER, environment: "practice", platform: "mt5", login: "1", server: "s", region: "london", connection_id: null, removed_at: null });
  const api = fakeMetaApi({
    "GET /users/current/accounts/acc123456": { body: { state: "DEPLOYED", connectionStatus: "CONNECTED", region: "london" } },
    "GET /users/current/accounts/acc123456/account-information": { body: { balance: 1000, currency: "USD", type: "ACCOUNT_TRADE_MODE_DEMO" } },
  });
  const ready = await readyManagedAccount(db, USER, "acc123456", "practice", api);
  assert.deepEqual(ready.credentials, { managed: "1", region: "london" });
  // The adapter then trades with the site's token, read at call time.
  assert.equal(tokenFor(ready.credentials), "platform-token");
  assert.equal(tokenFor({ token: "own" }), "own");
});

test("cancelling and the cleanup job delete accounts at MetaApi", async () => {
  const db = fakeDb();
  db.state.accounts.push({ metaapi_account_id: "acc123456", user_id: USER, environment: "practice", platform: "mt5", login: "1", server: "s", region: null, connection_id: null, removed_at: null });
  db.state.accounts.push({ metaapi_account_id: "orphan999", user_id: null, environment: "practice", platform: "mt5", login: "2", server: "s", region: null, connection_id: null, removed_at: null });
  const api = fakeMetaApi({ "DELETE /users/current/accounts/acc123456": { status: 204 }, "DELETE /users/current/accounts/orphan999": { status: 204 } });
  await cancelManagedAccount(db, USER, "acc123456", api);
  assert.ok(db.state.accounts[0].removed_at);

  // An account a connection uses is never removed by a stray cancel.
  db.state.accounts.push({ metaapi_account_id: "inuse0001", user_id: USER, environment: "practice", platform: "mt5", login: "3", server: "s", region: null, connection_id: null, removed_at: null, connected: true });
  await cancelManagedAccount(db, USER, "inuse0001", fakeMetaApi({}));
  assert.equal(db.state.accounts.at(-1).removed_at, null);
  assert.deepEqual(await cleanupManagedAccounts(db, api), { removed: 1, failed: 0, untracked: 0 });
  assert.ok(db.state.accounts[1].removed_at);
});

test("a slow MetaApi is not an error: the browser is told to ask again with the same transaction id", async () => {
  const slow = async () => { throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); };
  const result = await startManagedAccount(fakeDb(), USER, input({ transactionId: "b".repeat(32) }), slow);
  assert.deepEqual(result, { status: "pending", transactionId: "b".repeat(32), retryAfterSeconds: 10 });
});

test("cleanup deletes accounts this site created but never recorded, and leaves the owner's, another site's and recent ones alone", async () => {
  const db = fakeDb();
  db.state.accounts.push({ metaapi_account_id: "tracked01", user_id: USER, environment: "practice", platform: "mt5", login: "1", server: "s", region: null, connection_id: null, removed_at: null, connected: true });
  const old = new Date(Date.now() - 3 * 3_600_000).toISOString();
  const recent = new Date().toISOString();
  const api = fakeMetaApi({
    "GET /users/current/accounts": {
      body: [
        { _id: "lost00001", tags: ["corratrade", "practice", instanceTag()], createdAt: old }, // created during a lost slow add: delete
        { _id: "tracked01", tags: ["corratrade", "practice", instanceTag()], createdAt: old }, // recorded here: keep
        { _id: "owners001", tags: [], createdAt: old }, // the owner's own account: never touched
        { _id: "staging01", tags: ["corratrade", "practice", instanceTag("postgres://u:p@staging-db:5432/app")], createdAt: old }, // another site's: never touched
        { _id: "adding001", tags: ["corratrade", "practice", instanceTag()], createdAt: recent }, // still being connected: keep
      ],
    },
    "DELETE /users/current/accounts/lost00001": { status: 204 },
  });
  const original = db.query.bind(db);
  db.query = async (sql, params = []) => {
    if (sql.includes("metaapi_account_id = ANY($1::text[])")) {
      return { rows: params[0].filter((id) => db.state.accounts.some((a) => a.metaapi_account_id === id && !a.removed_at)).map((id) => ({ metaapi_account_id: id })) };
    }
    return original(sql, params);
  };
  const result = await cleanupManagedAccounts(db, api);
  assert.deepEqual(result, { removed: 1, failed: 0, untracked: 1 });
  assert.notEqual(instanceTag("postgres://u:p@prod-db:5432/app"), instanceTag("postgres://u:p@staging-db:5432/app"));
  assert.equal(instanceTag("postgres://a:secret@prod-db:5432/app"), instanceTag("postgres://b:other@prod-db:5432/app"), "the password is not part of it");
  const deletes = api.requests.filter((request) => request.key.startsWith("DELETE")).map((request) => request.key);
  assert.deepEqual(deletes, ["DELETE /users/current/accounts/lost00001"]);
});
