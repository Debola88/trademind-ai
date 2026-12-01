import assert from "node:assert/strict";
import test from "node:test";
import { signupFlow, forgotPasswordFlow } from "../apps/web/src/lib/server/account-flows.ts";
import { checkSignup, networkOf, SIGNUPS_PER_NETWORK_PER_DAY } from "../apps/api/src/lib/signup-guard.ts";
import { isDisposableEmail } from "../apps/api/src/lib/disposable-email.ts";
import { verifyHuman } from "../apps/web/src/lib/server/bot-check.ts";
import { describePlan } from "../apps/web/src/components/shell/account-status-card.tsx";

const FINGERPRINT = "a".repeat(64);
const body = (extra = {}) => ({ email: "ada@trader.test", password: "correct horse battery", acceptTerms: true, device: FINGERPRINT, ...extra });

function deps({ check = { allowed: true, trialEligible: true }, human = true } = {}) {
  const state = { created: [], recorded: [], checked: [] };
  return {
    state,
    signupEnabled: () => true,
    hashPassword: async (password) => `hash:${password}`,
    createAccount: async (email) => {
      state.created.push(email);
      return { id: "u1" };
    },
    findAccountByEmail: async () => null,
    issueToken: async () => "token",
    verifyEmail: async () => true,
    resetPassword: async () => true,
    recordAttempt: async () => 1,
    sendEmail: async () => undefined,
    buildLink: (path, token) => `https://example.test${path}?token=${token}`,
    logError: () => undefined,
    verifyHuman: async () => human,
    checkSignup: async (signals) => {
      state.checked.push(signals);
      return check;
    },
    recordSignup: async (...args) => {
      state.recorded.push(args);
    },
  };
}

test("a device that already has an account cannot open another, and no account is created", async () => {
  const d = deps({ check: { allowed: false, reason: "device" } });
  const result = await signupFlow(body(), "1.2.3.4", d, { deviceId: "device-1" });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, "DEVICE_HAS_ACCOUNT");
  assert.deepEqual(d.state.created, []);
});

test("the daily limit per network is reported plainly", async () => {
  const d = deps({ check: { allowed: false, reason: "network" } });
  const result = await signupFlow(body(), "1.2.3.4", d, { deviceId: "device-1" });
  assert.equal(result.status, 429);
  assert.equal(result.body.code, "NETWORK_LIMIT");
});

test("a new device signs up; its device, fingerprint and trial eligibility are recorded", async () => {
  const d = deps({ check: { allowed: true, trialEligible: false } });
  const result = await signupFlow(body(), "1.2.3.4", d, { deviceId: "device-1" });
  assert.equal(result.status, 200);
  assert.deepEqual(d.state.checked[0], { deviceId: "device-1", fingerprint: FINGERPRINT, ip: "1.2.3.4" });
  assert.equal(d.state.recorded[0][0], "u1");
  assert.equal(d.state.recorded[0][2], false, "this device had a trial before");
  // A malformed fingerprint is ignored rather than trusted.
  await signupFlow(body({ device: "not-a-hash" }), "1.2.3.4", d, { deviceId: "device-1" });
  assert.equal(d.state.checked[1].fingerprint, null);
});

test("throwaway inboxes and failed human checks are refused before anything is created", async () => {
  const d = deps();
  assert.equal((await signupFlow(body({ email: "x@mailinator.com" }), "1.2.3.4", d, { deviceId: "d" })).status, 400);
  assert.equal((await signupFlow(body(), "1.2.3.4", deps({ human: false }), { deviceId: "d" })).body.code, "BOT_CHECK");
  assert.equal((await forgotPasswordFlow({ email: "ada@trader.test" }, "1.2.3.4", deps({ human: false }))).body.code, "BOT_CHECK");
  assert.deepEqual(d.state.created, []);
  assert.equal(isDisposableEmail("someone@inbox.yopmail.com"), true, "subdomains too");
  assert.equal(isDisposableEmail("someone@gmail.com"), false);
});

test("the human check passes when not set up, and fails closed when Cloudflare cannot be reached", async () => {
  delete process.env.TURNSTILE_SECRET_KEY;
  assert.equal(await verifyHuman(undefined, "1.2.3.4"), true);
  process.env.TURNSTILE_SECRET_KEY = "secret";
  try {
    assert.equal(await verifyHuman(undefined, "1.2.3.4"), false, "no token");
    assert.equal(await verifyHuman("t", "1.2.3.4", async () => new Response(JSON.stringify({ success: true }))), true);
    assert.equal(await verifyHuman("t", "1.2.3.4", async () => { throw new Error("offline"); }), false);
  } finally {
    delete process.env.TURNSTILE_SECRET_KEY;
  }
});

test("guard: a device cookie blocks; a fingerprint only blocks on the same network; then the network limit and trial", async () => {
  const calls = [];
  const fakeDb = (answers) => ({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return answers.shift();
    },
  });
  assert.deepEqual(await checkSignup({ deviceId: "d", fingerprint: FINGERPRINT, ip: "1.2.3.4" }, fakeDb([{ rowCount: 1, rows: [{}] }])), { allowed: false, reason: "device" });
  assert.match(calls[0].sql, /d\.kind = 'fingerprint' AND d\.device_hash = \$2 AND d\.network_hash = \$3/);
  assert.match(calls[0].sql, /email_verified_at IS NOT NULL OR users\.created_at > now\(\) - interval '1 day'/, "unconfirmed accounts free the device after a day");
  assert.equal(calls[0].params.some((value) => value === "d" || value === FINGERPRINT), false, "only hashes reach the database");

  const full = String(SIGNUPS_PER_NETWORK_PER_DAY);
  assert.deepEqual(await checkSignup({ deviceId: "d", fingerprint: null, ip: "1.2.3.4" }, fakeDb([{ rowCount: 0, rows: [] }, { rows: [{ count: full }] }])), { allowed: false, reason: "network" });
  assert.deepEqual(
    await checkSignup({ deviceId: "d", fingerprint: null, ip: "1.2.3.4" }, fakeDb([{ rowCount: 0, rows: [] }, { rows: [{ count: "0" }] }, { rowCount: 1, rows: [{}] }])),
    { allowed: true, trialEligible: false },
  );
});

test("networks: an IPv4 address, or an IPv6 /64", () => {
  assert.equal(networkOf("1.2.3.4"), "1.2.3.4");
  assert.equal(networkOf("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(networkOf("2001:db8:aa:bb:1:2:3:4"), "2001:db8:aa:bb::/64");
  assert.equal(networkOf("2001:db8:aa:bb::9"), "2001:db8:aa:bb::/64");
});

test("the sidebar names admin, the trial and its time left", () => {
  const now = Date.parse("2026-11-30T12:00:00Z");
  assert.equal(describePlan({ plan: "free", admin: true }, now), "Admin");
  assert.equal(describePlan({ plan: "pro", trialEndsAt: "2026-12-02T12:00:00Z" }, now), "Pro trial · 2 days left");
  assert.equal(describePlan({ plan: "pro", trialEndsAt: "2026-11-30T17:00:00Z" }, now), "Pro trial · 5 h left");
  assert.equal(describePlan({ plan: "free", trialEndsAt: "2026-11-29T12:00:00Z" }, now), "Free");
});
