import assert from "node:assert/strict";
import test from "node:test";
import { inactiveReason, deactivateAccount, reactivateAccount } from "../apps/api/src/lib/account-store.ts";
import { deactivateFlow } from "../apps/web/src/lib/server/lifecycle-flows.ts";
import { requestReactivationFlow, reactivateFlow } from "../apps/web/src/lib/server/account-flows.ts";
import { TERMS_VERSION, legalDateText } from "../packages/shared/src/legal.mjs";
import { LEGAL_UPDATED } from "../apps/web/src/components/marketing/legal-layout.tsx";
import { readFileSync } from "node:fs";

function lifecycleDeps(over = {}) {
  const state = { deactivated: [], attempts: 0 };
  const deps = {
    getPasswordHash: async () => "hash",
    verifyPassword: async (p) => p === "right",
    countOtherActiveAdmins: async () => 1,
    deactivateAccount: async (id) => (state.deactivated.push(id), true),
    hasPaidSubscription: async () => false,
    recordAttempt: async () => ++state.attempts,
    ...over,
  };
  return { deps, state };
}
const user = { id: "u1", email: "a@b.com", role: "user" };

test("inactiveReason tells a self-deactivated account from a disabled one", () => {
  assert.equal(inactiveReason({ is_active: true, deactivated_at: null }), null);
  assert.equal(inactiveReason({ is_active: false, deactivated_at: new Date() }), "ACCOUNT_DEACTIVATED");
  assert.equal(inactiveReason({ is_active: false, deactivated_at: null }), "ACCOUNT_DISABLED");
});

test("deactivating needs the right password and each refusal leaves the account alone", async () => {
  let t = lifecycleDeps();
  assert.equal((await deactivateFlow(user, {}, t.deps)).status, 400);
  t = lifecycleDeps();
  assert.equal((await deactivateFlow(user, { password: "wrong" }, t.deps)).status, 403);
  assert.equal(t.state.deactivated.length, 0);
  t = lifecycleDeps({ getPasswordHash: async () => null });
  assert.equal((await deactivateFlow(user, { password: "right" }, t.deps)).status, 404);
  t = lifecycleDeps({ hasPaidSubscription: async () => true });
  assert.equal((await deactivateFlow(user, { password: "right" }, t.deps)).status, 409);
  assert.equal(t.state.deactivated.length, 0);
  t = lifecycleDeps({ countOtherActiveAdmins: async () => 0 });
  assert.equal((await deactivateFlow({ ...user, role: "admin" }, { password: "right" }, t.deps)).status, 409);
  assert.equal(t.state.deactivated.length, 0);
  t = lifecycleDeps({ deactivateAccount: async () => false });
  assert.equal((await deactivateFlow(user, { password: "right" }, t.deps)).status, 409);
});

test("deactivating works, and guessing the password is rate limited", async () => {
  const ok = lifecycleDeps();
  const result = await deactivateFlow(user, { password: "right" }, ok.deps);
  assert.equal(result.status, 200);
  assert.deepEqual(ok.state.deactivated, ["u1"]);
  const limited = lifecycleDeps({ recordAttempt: async () => 6 });
  assert.equal((await deactivateFlow(user, { password: "right" }, limited.deps)).status, 429);
  assert.equal(limited.state.deactivated.length, 0);
});

function flowDeps(account) {
  const state = { sent: [], tokens: [] };
  return {
    state,
    deps: {
      findAccountByEmail: async () => account,
      issueToken: async (id, purpose) => (state.tokens.push(purpose), `t-${id}`),
      sendEmail: async (m) => void state.sent.push(m),
      recordAttempt: async () => 1,
      reactivateAccount: async (t) => t === "good",
      buildLink: (path, token) => `https://site.test${path}?token=${token}`,
      logError: () => {},
    },
  };
}

test("reactivation emails go only to self-deactivated accounts, with an identical answer for everyone", async () => {
  const mine = { id: "u1", email: "a@b.com", emailVerifiedAt: new Date(), isActive: false, deactivatedAt: new Date() };
  const disabled = { ...mine, deactivatedAt: null };
  const active = { ...mine, isActive: true, deactivatedAt: null };
  const answers = [];
  for (const [account, expectMail] of [[mine, 1], [disabled, 0], [active, 0], [null, 0]]) {
    const t = flowDeps(account);
    const r = await requestReactivationFlow({ email: "a@b.com" }, "1.1.1.1", t.deps);
    answers.push(JSON.stringify(r));
    assert.equal(t.state.sent.length, expectMail);
    if (expectMail) assert.deepEqual(t.state.tokens, ["reactivate_account"]);
  }
  assert.equal(new Set(answers).size, 1);
});

test("reactivating spends a good token and rejects a bad one", async () => {
  const t = flowDeps(null);
  assert.equal((await reactivateFlow({ token: "good" }, "1.1.1.1", t.deps)).status, 200);
  assert.equal((await reactivateFlow({ token: "bad" }, "1.1.1.1", t.deps)).status, 400);
});

function fakeDb(handlers = []) {
  const calls = [];
  const db = {
    calls,
    async query(sql, params = []) {
      calls.push(sql.replace(/\s+/g, " ").trim());
      for (const [p, reply] of handlers) if (p.test(sql)) return reply;
      return { rows: [], rowCount: 0 };
    },
  };
  return db;
}

test("deactivateAccount ends sessions and unused tokens in one transaction", async () => {
  const db = fakeDb([[/UPDATE auth_users/, { rows: [], rowCount: 1 }]]);
  assert.equal(await deactivateAccount("u1", db), true);
  const sql = db.calls.join("\n");
  assert.match(sql, /BEGIN/);
  assert.match(sql, /DELETE FROM auth_sessions/);
  assert.match(sql, /COMMIT/);
  const already = fakeDb();
  assert.equal(await deactivateAccount("u1", already), false);
});

test("reactivateAccount refuses an unknown token without touching users", async () => {
  const db = fakeDb();
  assert.equal(await reactivateAccount("A".repeat(43), db), false);
  assert.ok(!db.calls.some((c) => /UPDATE auth_users/.test(c)));
});

test("the terms date shown on the pages is the version people accept", () => {
  assert.equal(legalDateText("2026-11-03"), "3 November 2026");
  assert.equal(LEGAL_UPDATED, legalDateText(TERMS_VERSION));
});

test("migration 011 adds the columns and the new token purpose", () => {
  const sql = readFileSync(new URL("../packages/database/migrations/011_account_lifecycle.sql", import.meta.url), "utf8");
  for (const needle of ["deactivated_at", "terms_accepted_at", "terms_version", "reactivate_account", "auth_users_deactivated_check"]) {
    assert.ok(sql.includes(needle), needle);
  }
});
