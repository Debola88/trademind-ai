import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../apps/web/src/proxy.ts";
import { loginBlockReason } from "../apps/api/src/lib/account-store.ts";
import {
  forgotPasswordFlow,
  resendVerificationFlow,
  resetPasswordFlow,
  signupFlow,
  verifyEmailFlow,
  waitlistFlow,
} from "../apps/web/src/lib/server/account-flows.ts";

const GOOD_PASSWORD = "correct horse battery";

// The sign-up form always sends the acceptance of the terms.
const signup = (body, ip, deps) =>
  signupFlow(body !== null && typeof body === "object" ? { acceptTerms: true, ...body } : body, ip, deps);

function makeDeps(overrides = {}) {
  const state = {
    sent: [],
    tokens: [],
    attempts: new Map(),
    accounts: new Map(),
    consents: new Map(),
    errors: [],
    hashes: 0,
    reset: null,
  };
  const deps = {
    signupEnabled: () => true,
    hashPassword: async (password) => {
      state.hashes += 1;
      return `hash:${password}`;
    },
    createAccount: async (email, hash, consent) => {
      if (state.accounts.has(email)) return null;
      const id = `u${state.accounts.size + 1}`;
      state.accounts.set(email, { id, email, emailVerifiedAt: null, isActive: true, hash });
      if (consent) state.consents.set(email, consent);
      return { id };
    },
    findAccountByEmail: async (email) => state.accounts.get(email) ?? null,
    issueToken: async (userId, purpose) => {
      const token = `${purpose}-${userId}-${state.tokens.length}`;
      state.tokens.push({ userId, purpose, token });
      return token;
    },
    verifyEmail: async (token) => token === "good-token",
    resetPassword: async (token, hash) => {
      state.reset = { token, hash };
      return token === "good-token";
    },
    recordAttempt: async (key) => {
      const count = (state.attempts.get(key) ?? 0) + 1;
      state.attempts.set(key, count);
      return count;
    },
    sendEmail: async (message) => {
      state.sent.push(message);
    },
    buildLink: (path, token) => `https://site.test${path}?token=${token}`,
    logError: (message) => state.errors.push(message),
    ...overrides,
  };
  return { deps, state };
}

const addAccount = (state, email, changes = {}) =>
  state.accounts.set(email, { id: `id-${email}`, email, emailVerifiedAt: null, isActive: true, ...changes });

test("signup is refused, with no side effects, while it is closed", async () => {
  const { deps, state } = makeDeps({ signupEnabled: () => false });
  const result = await signup({ email: "ada@example.com", password: GOOD_PASSWORD }, "1.1.1.1", deps);
  assert.equal(result.status, 403);
  assert.match(result.body.error, /not open yet/);
  assert.equal(state.accounts.size, 0);
  assert.equal(state.sent.length, 0);
  assert.equal(state.hashes, 0);
  assert.equal(state.attempts.size, 0);
});

test("signup needs the terms accepted, and does nothing without it", async () => {
  for (const acceptTerms of [undefined, false, "true", 1, null]) {
    const { deps, state } = makeDeps();
    const result = await signupFlow({ email: "ada@example.com", password: GOOD_PASSWORD, acceptTerms }, "1.1.1.1", deps);
    assert.equal(result.status, 400, String(acceptTerms));
    assert.match(result.body.error, /Accept the Terms/);
    assert.equal(state.accounts.size, 0);
    assert.equal(state.hashes, 0);
    assert.equal(state.attempts.size, 0, "a refused request does not use up rate-limit attempts");
  }
});

test("signup validates the email and password before doing any work", async () => {
  for (const [body, pattern] of [
    [{ email: "nope", password: GOOD_PASSWORD }, /valid email/],
    [{ email: "ada@example.com", password: "short" }, /at least 12/],
    [{ email: "ada@example.com", password: "ada@example.com" }, /cannot be your email/],
    [{ email: "ada@example.com" }, /Enter a password/],
    [null, /valid email/],
    ["text", /valid email/],
  ]) {
    const { deps, state } = makeDeps();
    const result = await signup(body, "1.1.1.1", deps);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.match(result.body.error, pattern);
    assert.equal(state.accounts.size, 0);
    assert.equal(state.hashes, 0);
  }
});

test("a successful signup creates an unverified account and emails a confirmation link", async () => {
  const { deps, state } = makeDeps();
  const result = await signup({ email: "  Ada@Example.com ", password: GOOD_PASSWORD }, "1.1.1.1", deps);
  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.equal(state.accounts.get("ada@example.com").hash, `hash:${GOOD_PASSWORD}`);
  assert.equal(state.accounts.get("ada@example.com").emailVerifiedAt, null);
  assert.equal(state.consents.get("ada@example.com").termsVersion, "7 December 2026");
  assert.equal(state.consents.get("ada@example.com").privacyVersion, "7 December 2026");
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].to, "ada@example.com");
  assert.ok(state.sent[0].text.includes("https://site.test/verify-email?token=verify_email-u1-0"));
});

test("signup answers identically whether or not the address is already registered", async () => {
  const fresh = makeDeps();
  const freshResult = await signup({ email: "ada@example.com", password: GOOD_PASSWORD }, "1.1.1.1", fresh.deps);

  const taken = makeDeps();
  addAccount(taken.state, "ada@example.com", { emailVerifiedAt: new Date() });
  const takenResult = await signup({ email: "ada@example.com", password: GOOD_PASSWORD }, "1.1.1.1", taken.deps);

  assert.deepEqual(takenResult, freshResult);
  assert.equal(taken.state.sent.length, 0);
  assert.equal(taken.state.accounts.size, 1);
  assert.equal(taken.state.accounts.get("ada@example.com").hash, undefined, "the existing password was not replaced");
  // The same hashing work happens either way, so timing does not give it away.
  assert.equal(taken.state.hashes, fresh.state.hashes);
});

test("a failure to send the email is logged, not reported, so the answer never changes", async () => {
  const { deps, state } = makeDeps({
    sendEmail: async () => {
      throw new Error("provider down");
    },
  });
  const result = await signup({ email: "ada@example.com", password: GOOD_PASSWORD }, "1.1.1.1", deps);
  assert.equal(result.status, 200);
  assert.deepEqual(state.errors, ["Account email could not be sent."]);
  assert.equal(state.accounts.size, 1);
});

test("signup is limited per caller address", async () => {
  const { deps, state } = makeDeps();
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const result = await signup({ email: `user${attempt}@example.com`, password: GOOD_PASSWORD }, "9.9.9.9", deps);
    assert.equal(result.status, 200);
  }
  const blocked = await signup({ email: "user6@example.com", password: GOOD_PASSWORD }, "9.9.9.9", deps);
  assert.equal(blocked.status, 429);
  assert.equal(state.accounts.has("user6@example.com"), false);
  const elsewhere = await signup({ email: "user7@example.com", password: GOOD_PASSWORD }, "8.8.8.8", deps);
  assert.equal(elsewhere.status, 200);
});

test("email confirmation accepts a good token, rejects others, and is rate limited", async () => {
  const { deps } = makeDeps();
  assert.deepEqual(await verifyEmailFlow({ token: "good-token" }, "1.1.1.1", deps), { status: 200, body: { success: true } });
  for (const body of [{ token: "bad" }, {}, null, { token: 5 }]) {
    const result = await verifyEmailFlow(body, "1.1.1.1", deps);
    assert.equal(result.status, 400);
    assert.match(result.body.error, /invalid or has expired/);
  }
  const limited = makeDeps();
  for (let attempt = 0; attempt < 20; attempt += 1) await verifyEmailFlow({ token: "bad" }, "2.2.2.2", limited.deps);
  assert.equal((await verifyEmailFlow({ token: "good-token" }, "2.2.2.2", limited.deps)).status, 429);
});

test("resending a confirmation only mails unverified, active accounts, and answers identically", async () => {
  const { deps, state } = makeDeps();
  addAccount(state, "waiting@example.com");
  addAccount(state, "done@example.com", { emailVerifiedAt: new Date() });
  addAccount(state, "off@example.com", { isActive: false });

  const results = [];
  for (const email of ["waiting@example.com", "done@example.com", "off@example.com", "nobody@example.com"]) {
    results.push(await resendVerificationFlow({ email }, `ip-${email}`, deps));
  }
  for (const result of results) assert.deepEqual(result, results[0]);
  assert.equal(results[0].status, 200);
  assert.deepEqual(state.sent.map((message) => message.to), ["waiting@example.com"]);
  assert.ok(state.sent[0].text.includes("/verify-email?token=verify_email-id-waiting@example.com-0"));
});

test("password reset mails any active account, including unverified, and answers identically", async () => {
  const { deps, state } = makeDeps();
  addAccount(state, "verified@example.com", { emailVerifiedAt: new Date() });
  addAccount(state, "waiting@example.com");
  addAccount(state, "off@example.com", { isActive: false });

  const results = [];
  for (const email of ["verified@example.com", "waiting@example.com", "off@example.com", "nobody@example.com"]) {
    results.push(await forgotPasswordFlow({ email }, `ip-${email}`, deps));
  }
  for (const result of results) assert.deepEqual(result, results[0]);
  assert.deepEqual(state.sent.map((message) => message.to), ["verified@example.com", "waiting@example.com"]);
  assert.ok(state.sent.every((message) => message.text.includes("/reset-password?token=reset_password-")));
  assert.equal((await forgotPasswordFlow({ email: "nope" }, "1.1.1.1", deps)).status, 400);
});

test("mail-sending endpoints cannot be used to flood one inbox or from one caller", async () => {
  const { deps, state } = makeDeps();
  addAccount(state, "victim@example.com", { emailVerifiedAt: new Date() });

  // Many different callers aiming at one address: only the first few mails go out.
  const answers = [];
  for (let caller = 0; caller < 8; caller += 1) {
    answers.push(await forgotPasswordFlow({ email: "victim@example.com" }, `caller-${caller}`, deps));
  }
  assert.equal(state.sent.length, 3);
  for (const answer of answers) assert.deepEqual(answer, answers[0]);

  // One caller trying many addresses is cut off outright.
  const spray = makeDeps();
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    assert.equal((await forgotPasswordFlow({ email: `user${attempt}@example.com` }, "spray-ip", spray.deps)).status, 200);
  }
  assert.equal((await forgotPasswordFlow({ email: "user6@example.com" }, "spray-ip", spray.deps)).status, 429);
});

test("resetting a password checks the new password first and reports a bad link plainly", async () => {
  const weak = makeDeps();
  const weakResult = await resetPasswordFlow({ token: "good-token", password: "short" }, "1.1.1.1", weak.deps);
  assert.equal(weakResult.status, 400);
  assert.match(weakResult.body.error, /at least 12/);
  assert.equal(weak.state.reset, null, "the token must not be spent on a rejected password");

  const good = makeDeps();
  assert.deepEqual(await resetPasswordFlow({ token: "good-token", password: GOOD_PASSWORD }, "1.1.1.1", good.deps), {
    status: 200,
    body: { success: true },
  });
  assert.deepEqual(good.state.reset, { token: "good-token", hash: `hash:${GOOD_PASSWORD}` });

  const bad = await resetPasswordFlow({ token: "stale", password: GOOD_PASSWORD }, "1.1.1.1", makeDeps().deps);
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /invalid or has expired/);

  const limited = makeDeps();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await resetPasswordFlow({ token: "stale", password: GOOD_PASSWORD }, "3.3.3.3", limited.deps);
  }
  assert.equal((await resetPasswordFlow({ token: "good-token", password: GOOD_PASSWORD }, "3.3.3.3", limited.deps)).status, 429);
});

test("a correct password does not open a session until the email is confirmed", () => {
  assert.equal(loginBlockReason({ email_verified_at: null }), "EMAIL_NOT_VERIFIED");
  assert.equal(loginBlockReason({ email_verified_at: new Date() }), null);
});

test("the account pages are public and everything else still needs a session", () => {
  const visit = (path, cookie) =>
    proxy(new NextRequest(`http://localhost${path}`, cookie ? { headers: { cookie: `trademind-auth-session=${cookie}` } } : {}));
  for (const path of ["/login", "/signup", "/verify-email", "/forgot-password", "/reset-password"]) {
    const response = visit(path);
    assert.equal(response.headers.get("location"), null, path);
  }
  for (const path of ["/overview", "/tester", "/settings"]) {
    const response = visit(path);
    assert.match(response.headers.get("location") ?? "", /\/login\?next=/, path);
    assert.equal(visit(path, "x".repeat(43)).headers.get("location"), null, `${path} with a session cookie`);
  }
});

test("the waitlist stores a valid address once, answers the same for repeats, and refuses bad input and floods", async () => {
  const joined = [];
  let attempts = 0;
  const deps = { recordAttempt: async () => ++attempts, verifyHuman: async (token) => token === "human", join: async (email) => { joined.push(email); return true; } };
  const ok = await waitlistFlow({ email: "  Person@Example.com ", botToken: "human" }, "1.2.3.4", deps);
  assert.equal(ok.status, 200);
  assert.deepEqual(joined, ["person@example.com"]);
  assert.equal((await waitlistFlow({ email: "not an email" }, "1.2.3.4", deps)).status, 400);
  assert.equal((await waitlistFlow({ email: "a@example.com", botToken: "robot" }, "1.2.3.4", deps)).status, 400);
  assert.equal(joined.length, 1, "refused requests store nothing");
  attempts = 5;
  assert.equal((await waitlistFlow({ email: "b@example.com", botToken: "human" }, "1.2.3.4", deps)).status, 429);
});
