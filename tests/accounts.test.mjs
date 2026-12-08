import assert from "node:assert/strict";
import test from "node:test";
import {
  checkPassword,
  consumeToken,
  createAccount,
  deleteAccount,
  LastOwnerError,
  findAccountByEmail,
  hashToken,
  issueToken,
  normalizeEmail,
  rateLimitKey,
  resetPassword,
  TOKEN_LIFETIME_HOURS,
  verifyEmail,
} from "../apps/api/src/lib/account-store.ts";
import {
  buildLink,
  EmailConfigError,
  passwordResetEmail,
  sendEmail,
  siteUrl,
  verificationEmail,
} from "../apps/api/src/lib/email.ts";

function fakeDb(handlers = []) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      for (const [pattern, reply] of handlers) {
        if (pattern.test(sql)) return typeof reply === "function" ? reply(params) : reply;
      }
      return { rows: [], rowCount: 0 };
    },
  };
}
const verbs = (db) => db.calls.map((call) => call.sql.split(" ").slice(0, 2).join(" "));
const VALID_TOKEN = "A".repeat(43);

function withEnv(changes, body) {
  const previous = {};
  for (const [key, value] of Object.entries(changes)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  try {
    const result = body();
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test("emails are trimmed, lowercased and validated", () => {
  assert.equal(normalizeEmail("  Ada@Example.COM "), "ada@example.com");
  for (const bad of ["", "nope", "a@b", "a b@c.com", null, 5, `${"a".repeat(250)}@x.com`]) {
    assert.equal(normalizeEmail(bad), null, String(bad));
  }
});

test("passwords must be long enough and not trivially weak", () => {
  assert.equal(checkPassword("correct horse battery", "a@b.com"), null);
  assert.match(checkPassword("short1"), /at least 12/);
  assert.match(checkPassword("x".repeat(257)), /at most 256/);
  assert.match(checkPassword("ada@example.com", "ADA@example.com"), /cannot be your email/);
  assert.match(checkPassword("aaaaaaaaaaaaaaaa"), /less repetitive/);
  assert.match(checkPassword(undefined), /Enter a password/);
});

test("rate limit keys differ by scope and by who is asking, and tokens hash consistently", () => {
  assert.equal(rateLimitKey("signup", "1.1.1.1"), rateLimitKey("signup", "1.1.1.1"));
  assert.notEqual(rateLimitKey("signup", "1.1.1.1"), rateLimitKey("forgot", "1.1.1.1"));
  assert.notEqual(rateLimitKey("forgot", "a", "b"), rateLimitKey("forgot", "ab"));
  assert.equal(hashToken("abc"), hashToken("abc"));
  assert.match(hashToken("abc"), /^[0-9a-f]{64}$/);
});

test("creating an account reports an existing email as null instead of failing", async () => {
  const created = fakeDb([[/INSERT INTO auth_users/, { rows: [{ id: "u1" }] }]]);
  assert.deepEqual(await createAccount("a@b.com", "hash", created), { id: "u1" });
  assert.match(created.calls[0].sql, /ON CONFLICT \(email\) DO NOTHING/);
  assert.equal(await createAccount("a@b.com", "hash", fakeDb()), null);
});

test("creating an account stores the accepted legal document versions", async () => {
  const db = fakeDb([[/INSERT INTO auth_users/, { rows: [{ id: "u1" }] }]]);
  await createAccount("a@b.com", "hash", {
    termsVersion: "3 November 2026",
    privacyVersion: "3 November 2026",
  }, db);
  assert.match(db.calls[0].sql, /terms_version/);
  assert.deepEqual(db.calls[0].params, [
    "a@b.com",
    "hash",
    "3 November 2026",
    "3 November 2026",
  ]);
});

test("finding an account maps the row", async () => {
  const when = new Date("2026-11-03T00:00:00Z");
  const db = fakeDb([[/FROM auth_users/, { rows: [{ id: "u1", email: "a@b.com", email_verified_at: when, is_active: true }] }]]);
  assert.deepEqual(await findAccountByEmail("a@b.com", db), { id: "u1", email: "a@b.com", emailVerifiedAt: when, isActive: true });
  assert.equal(await findAccountByEmail("x@y.com", fakeDb()), null);
});

test("issuing a token retires older ones and stores only the hash", async () => {
  const db = fakeDb();
  const token = await issueToken("u1", "reset_password", db);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(verbs(db), ["UPDATE auth_email_tokens", "INSERT INTO"]);
  assert.match(db.calls[0].sql, /used_at IS NULL/);
  assert.deepEqual(db.calls[1].params, [hashToken(token), "u1", "reset_password", TOKEN_LIFETIME_HOURS.reset_password]);
  assert.equal(JSON.stringify(db.calls).includes(token), false);
  assert.equal(TOKEN_LIFETIME_HOURS.reset_password, 1);
  assert.equal(TOKEN_LIFETIME_HOURS.verify_email, 24);
  assert.notEqual(await issueToken("u1", "verify_email", fakeDb()), token);
});

test("a token is spent in one conditional statement and malformed ones never reach the database", async () => {
  for (const bad of [undefined, null, 42, "", "short", `${"A".repeat(42)}!`, "A".repeat(44)]) {
    const db = fakeDb();
    assert.equal(await consumeToken(bad, "verify_email", db), null);
    assert.equal(db.calls.length, 0);
  }
  const db = fakeDb([[/UPDATE auth_email_tokens/, { rows: [{ user_id: "u9" }] }]]);
  assert.equal(await consumeToken(VALID_TOKEN, "reset_password", db), "u9");
  const { sql, params } = db.calls[0];
  assert.match(sql, /used_at IS NULL AND expires_at > now\(\)/);
  assert.match(sql, /RETURNING user_id/);
  assert.deepEqual(params, [hashToken(VALID_TOKEN), "reset_password"]);
  assert.equal(await consumeToken(VALID_TOKEN, "reset_password", fakeDb()), null);
});

test("verifying an email marks the account, and starts the trial, only when the token is good", async () => {
  const good = fakeDb([[/UPDATE auth_email_tokens/, { rows: [{ user_id: "u1" }] }]]);
  assert.equal(await verifyEmail(VALID_TOKEN, good), true);
  assert.match(good.calls[1].sql, /SET email_verified_at = COALESCE\(email_verified_at, now\(\)\)/);
  // Confirming starts the 3-day trial, once, only for an eligible account.
  assert.match(good.calls[1].sql, /trial_ends_at = CASE WHEN trial_eligible AND trial_ends_at IS NULL/);
  assert.deepEqual(good.calls[1].params, ["u1", 3]);

  const bad = fakeDb();
  assert.equal(await verifyEmail(VALID_TOKEN, bad), false);
  assert.equal(bad.calls.some((call) => /UPDATE auth_users/.test(call.sql)), false);
});

test("resetting a password changes it, verifies the email and signs the user out everywhere", async () => {
  const db = fakeDb([[/UPDATE auth_email_tokens/, { rows: [{ user_id: "u1" }] }]]);
  assert.equal(await resetPassword(VALID_TOKEN, "new-hash", db), true);
  assert.deepEqual(verbs(db), ["BEGIN", "UPDATE auth_email_tokens", "UPDATE auth_users", "DELETE FROM", "UPDATE auth_email_tokens", "COMMIT"]);
  // Every other reset or invitation link for this account is used up too.
  const expire = db.calls.filter((call) => /UPDATE auth_email_tokens/.test(call.sql)).at(-1);
  assert.ok(expire.sql.includes("purpose IN ('reset_password', 'set_password')"), expire.sql);
  assert.deepEqual(db.calls[2].params, ["u1", "new-hash"]);
  assert.match(db.calls[2].sql, /is_active = true/);
  assert.match(db.calls[3].sql, /DELETE FROM auth_sessions WHERE user_id = \$1/);
});

test("a bad reset token changes nothing, and a database error rolls back", async () => {
  const bad = fakeDb();
  assert.equal(await resetPassword(VALID_TOKEN, "new-hash", bad), false);
  // A reset link is tried first, then an invitation link (accounts the team opened).
  assert.deepEqual(verbs(bad), ["BEGIN", "UPDATE auth_email_tokens", "UPDATE auth_email_tokens", "ROLLBACK"]);
  assert.deepEqual(bad.calls.filter((call) => /auth_email_tokens/.test(call.sql)).map((call) => call.params[1]), ["reset_password", "set_password"]);
  assert.equal(bad.calls.some((call) => /UPDATE auth_users|DELETE FROM/.test(call.sql)), false);

  const broken = fakeDb([
    [/UPDATE auth_email_tokens/, { rows: [{ user_id: "u1" }] }],
    [/UPDATE auth_users/, () => { throw new Error("connection lost"); }],
  ]);
  await assert.rejects(resetPassword(VALID_TOKEN, "new-hash", broken), /connection lost/);
  assert.ok(verbs(broken).includes("ROLLBACK"));
  assert.equal(verbs(broken).includes("COMMIT"), false);
});

test("an invitation link sets the first password, once", async () => {
  // The reset-link lookup finds nothing; the invitation lookup finds the user.
  let tokenCalls = 0;
  const db = fakeDb([
    [/UPDATE auth_email_tokens/, () => (++tokenCalls === 2 ? { rows: [{ user_id: "u1" }] } : { rows: [] })],
    [/UPDATE auth_users/, { rows: [], rowCount: 1 }],
  ]);
  assert.equal(await resetPassword(VALID_TOKEN, "new-hash", db), true);
  assert.ok(verbs(db).includes("COMMIT"));
  assert.ok(db.calls.some((call) => /UPDATE auth_users/.test(call.sql) && call.params.includes("new-hash")));
});

test("account deletion removes paper trades and the account transactionally", async () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const db = fakeDb([[/DELETE FROM auth_users/, { rows: [{ id: "u1" }] }]]);
  assert.equal(await deleteAccount(userId, db), true);
  assert.deepEqual(verbs(db), ["BEGIN", "SELECT id", "DELETE FROM", "DELETE FROM", "COMMIT"]);
  assert.match(db.calls[2].sql, /DELETE FROM paper_trades WHERE session_id = \$1/);
  assert.deepEqual(db.calls[2].params, [userId]);
  assert.equal(await deleteAccount("not-a-uuid", fakeDb()), false);
});

test("the only owner account cannot be deleted; one of two owners can", async () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const alone = fakeDb([[/role = 'superadmin'/, { rows: [{ id: userId }] }]]);
  await assert.rejects(deleteAccount(userId, alone), LastOwnerError);
  assert.deepEqual(verbs(alone), ["BEGIN", "SELECT id", "ROLLBACK"]);
  const two = fakeDb([[/role = 'superadmin'/, { rows: [{ id: userId }, { id: "other" }] }], [/DELETE FROM auth_users/, { rows: [{ id: userId }] }]]);
  assert.equal(await deleteAccount(userId, two), true);
});

test("the site address must be valid, and https and public in production", () => {
  withEnv({ NODE_ENV: "development", NEXT_PUBLIC_SITE_URL: undefined }, () => {
    assert.equal(siteUrl(), "http://localhost:3000");
  });
  withEnv({ NODE_ENV: "development", NEXT_PUBLIC_SITE_URL: "https://app.example.com/" }, () => {
    assert.equal(siteUrl(), "https://app.example.com");
    assert.equal(buildLink("/verify-email", "a b+c"), "https://app.example.com/verify-email?token=a+b%2Bc");
  });
  withEnv({ NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: undefined }, () => {
    assert.throws(() => siteUrl(), EmailConfigError);
  });
  for (const bad of ["http://app.example.com", "https://localhost:3000", "not a url", "ftp://x.com"]) {
    withEnv({ NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: bad }, () => {
      assert.throws(() => siteUrl(), EmailConfigError, bad);
    });
  }
});

test("email templates include the link, the lifetime, and escape anything unsafe", () => {
  const verify = verificationEmail("a@b.com", "https://x.test/verify-email?token=abc&x=1");
  assert.equal(verify.to, "a@b.com");
  assert.match(verify.subject, /Confirm/);
  assert.match(verify.text, /24 hours/);
  assert.ok(verify.text.includes("https://x.test/verify-email?token=abc&x=1"));
  assert.ok(verify.html.includes("token=abc&#38;x=1"));

  const reset = passwordResetEmail("a@b.com", 'https://x.test/r?token="><script>');
  assert.match(reset.text, /1 hour/);
  assert.match(reset.text, /signed out everywhere/);
  assert.equal(reset.html.includes("<script>"), false);
});

test("sending uses Resend with the right payload and surfaces failures without leaking details", async () => {
  const message = verificationEmail("ada@example.com", "https://x.test/v?token=t");
  await withEnv({ RESEND_API_KEY: "re_key", EMAIL_FROM: "TradeMind <no-reply@x.test>", NODE_ENV: "production" }, async () => {
    const seen = [];
    const ok = await sendEmail(message, async (url, init) => {
      seen.push({ url, init });
      return new Response("{}", { status: 200 });
    });
    assert.deepEqual(ok, { delivered: true });
    assert.equal(seen[0].url, "https://api.resend.com/emails");
    assert.equal(seen[0].init.headers.Authorization, "Bearer re_key");
    const body = JSON.parse(seen[0].init.body);
    assert.deepEqual(body.to, ["ada@example.com"]);
    assert.equal(body.from, "TradeMind <no-reply@x.test>");
    assert.equal(body.subject, message.subject);

    await assert.rejects(
      sendEmail(message, async () => new Response('{"to":"ada@example.com","key":"re_key"}', { status: 422 })),
      (error) => /HTTP 422/.test(error.message) && !/ada@example\.com|re_key/.test(error.message),
    );
  });
});

test("missing email settings fail in production and only log in development", async () => {
  const message = passwordResetEmail("ada@example.com", "https://x.test/r?token=t");
  await withEnv({ RESEND_API_KEY: undefined, NODE_ENV: "production" }, async () => {
    await assert.rejects(sendEmail(message), EmailConfigError);
  });
  await withEnv({ RESEND_API_KEY: "re_key", EMAIL_FROM: undefined, NODE_ENV: "production" }, async () => {
    await assert.rejects(sendEmail(message), /EMAIL_FROM/);
  });
  await withEnv({ RESEND_API_KEY: undefined, NODE_ENV: "development" }, async () => {
    const original = console.info;
    const lines = [];
    console.info = (line) => lines.push(String(line));
    try {
      assert.deepEqual(await sendEmail(message, async () => { throw new Error("must not be called"); }), { delivered: false });
    } finally {
      console.info = original;
    }
    assert.ok(lines[0].includes("ada@example.com") && lines[0].includes("https://x.test/r?token=t"));
  });
});
