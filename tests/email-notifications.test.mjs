import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { renderTemplate, templateVariables } from "../email-templates/render.mjs";
import { renderEmail, sampleVariables, TEMPLATE_IDS } from "../packages/shared/src/email/templates.mjs";
import { unsubscribeToken, verifyUnsubscribeToken } from "../apps/api/src/lib/mail/links.ts";
import { composeMessage, queueEmail, retryDelayMinutes, sendQueuedEmails } from "../apps/api/src/lib/mail/outbox.ts";
import { notify, termsStatus } from "../apps/api/src/lib/mail/notifications.ts";
import { handleResendEvent, verifyResendWebhook } from "../apps/api/src/lib/mail/suppressions.ts";
import { signupFlow } from "../apps/web/src/lib/server/account-flows.ts";

const USER = "11111111-1111-1111-1111-111111111111";
const globals = { brandName: "CorraTrade", siteUrl: "https://corra.test", recipientEmail: "a@b.test", preferencesUrl: "https://corra.test/settings", unsubscribeUrl: "https://corra.test/unsubscribe?token=t" };

// ---------------------------------------------------------------- renderer

test("the renderer escapes by default, allows trusted HTML, and handles sections", () => {
  const out = renderTemplate("{{a}}|{{{b}}}|{{#if c}}yes{{else}}no{{/if}}|{{#each rows}}[{{n}}{{outer}}]{{/each}}", { a: "<x>", b: "<i>ok</i>", c: false, outer: "!", rows: [{ n: 1 }, { n: 2 }] }, { html: true });
  assert.equal(out, "&#60;x&#62;|<i>ok</i>|no|[1!][2!]");
  assert.equal(renderTemplate("{{missing}}", {}), "");
  assert.throws(() => renderTemplate("{{#if a}}open", {}), /not closed/);
  assert.deepEqual(templateVariables("{{a.b}} {{#each list}}{{inner}}{{/each}}").sort(), ["a", "list"]);
});

// The templates live in email-templates/, edited apart from the code. This is
// the code's side of the contract: every email it sends must exist there.
const SENT_BY_THE_APP = [
  "verify-email", "password-reset", "terms-updated", "marketing", "product-update",
  "trade-approval-request", "order-filled", "position-closed", "strategy-paused",
  "broker-connection-error", "signal-alert", "community-mention", "connection-request",
];

test("the installed template package has every email the app sends", () => {
  const missing = SENT_BY_THE_APP.filter((id) => !TEMPLATE_IDS.includes(id));
  assert.deepEqual(missing, [], "add the template to email-templates/");
});

test("every template renders with its samples, and non-essential ones carry an unsubscribe link", () => {
  for (const id of TEMPLATE_IDS) {
    const rendered = renderEmail(id, sampleVariables(id), globals);
    assert.ok(rendered.subject.length > 0, id);
    assert.match(rendered.html, /^<!doctype html>/i, id);
    if (rendered.category === "transactional") assert.doesNotMatch(rendered.text, /Unsubscribe/, id);
    else assert.match(rendered.text, /Unsubscribe: https:\/\/corra\.test\/unsubscribe/, id);
  }
});

test("rendering refuses missing variables and a missing unsubscribe link", () => {
  assert.throws(() => renderEmail("signal-alert", {}, globals), /missing/);
  assert.throws(() => renderEmail("signal-alert", sampleVariables("signal-alert"), { ...globals, unsubscribeUrl: null }), /unsubscribe/);
  // Transactional emails never show one even if given.
  assert.doesNotMatch(renderEmail("verify-email", sampleVariables("verify-email"), globals).text, /Unsubscribe/);
});

// ---------------------------------------------------------------- links

test("unsubscribe tokens verify, and cannot be edited to another user or category", () => {
  const env = { EMAIL_LINK_SECRET: "s3cret" };
  const token = unsubscribeToken(USER, "marketing", env);
  assert.deepEqual(verifyUnsubscribeToken(token, env), { userId: USER, category: "marketing" });
  const [, , signature] = token.split(".");
  assert.equal(verifyUnsubscribeToken(`${USER}.all.${signature}`, env), null);
  assert.equal(verifyUnsubscribeToken(token, { EMAIL_LINK_SECRET: "other" }), null);
  assert.equal(verifyUnsubscribeToken("garbage", env), null);
  assert.throws(() => unsubscribeToken(USER, "all", { NODE_ENV: "production" }), /EMAIL_LINK_SECRET/);
});

test("Resend webhooks are accepted only with a valid, recent Svix signature", () => {
  const secretBytes = Buffer.from("webhook-secret-bytes");
  const secret = `whsec_${secretBytes.toString("base64")}`;
  const now = 1_764_000_000_000;
  const body = JSON.stringify({ type: "email.bounced" });
  const timestamp = String(now / 1000);
  const signature = createHmac("sha256", secretBytes).update(`msg_1.${timestamp}.${body}`).digest("base64");
  const headers = { id: "msg_1", timestamp, signature: `v1,${signature}` };
  assert.equal(verifyResendWebhook(headers, body, secret, now), true);
  assert.equal(verifyResendWebhook(headers, `${body} `, secret, now), false);
  assert.equal(verifyResendWebhook(headers, body, secret, now + 10 * 60_000), false);
  assert.equal(verifyResendWebhook({ ...headers, signature: "v1,AAAA v2,zzz" }, body, secret, now), false);
});

// ---------------------------------------------------------------- outbox

function mailDb({ consents = {}, suppressed = false, failSend = false } = {}) {
  const rows = [];
  const calls = [];
  return {
    rows,
    calls,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      calls.push(text);
      if (text.startsWith("SELECT 1 FROM email_suppressions")) return { rows: suppressed ? [{}] : [], rowCount: suppressed ? 1 : 0 };
      if (text.includes("FROM consent_records")) {
        return { rows: Object.entries(consents).map(([kind, granted]) => ({ kind, granted, version: "1", created_at: new Date() })) };
      }
      if (text.startsWith("INSERT INTO email_outbox")) {
        if (params[5] && rows.some((row) => row.dedupe === params[5])) return { rows: [] };
        const row = { id: `e${rows.length + 1}`, user_id: params[0], to_email: params[1], template: params[2], category: params[3], variables: JSON.parse(params[4]), dedupe: params[5], attempts: 0, status: "queued" };
        rows.push(row);
        return { rows: [{ id: row.id }] };
      }
      if (text.startsWith("UPDATE email_outbox SET status = 'queued' WHERE status = 'sending'")) return { rows: [] };
      if (text.startsWith("UPDATE email_outbox SET status = 'sending'")) {
        const due = rows.filter((row) => row.status === "queued");
        due.forEach((row) => { row.status = "sending"; row.attempts += 1; });
        return { rows: due.map((row) => ({ ...row })) };
      }
      if (text.startsWith("UPDATE email_outbox SET")) {
        const row = rows.find((item) => item.id === params[0]);
        row.status = text.match(/status = '(\w+)'/)[1];
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${text.slice(0, 80)}`);
    },
    failSend,
  };
}

test("non-essential email needs consent and an unsuppressed address; transactional does not", async () => {
  const input = { userId: USER, to: "T@Example.com", template: "signal-alert", variables: sampleVariables("signal-alert"), dedupeKey: "signal:1" };
  assert.deepEqual(await queueEmail(input, mailDb()), { queued: false, reason: "no_consent" });
  assert.deepEqual(await queueEmail(input, mailDb({ consents: { trade_alerts: true }, suppressed: true })), { queued: false, reason: "suppressed" });
  const db = mailDb({ consents: { trade_alerts: true } });
  assert.equal((await queueEmail(input, db)).queued, true);
  assert.equal(db.rows[0].to_email, "t@example.com");
  assert.deepEqual(await queueEmail(input, db), { queued: false, reason: "duplicate" });
  const security = await queueEmail({ ...input, template: "new-login", variables: sampleVariables("new-login"), dedupeKey: "x" }, mailDb({ suppressed: true }));
  assert.equal(security.queued, true);
});

test("composed messages get absolute links and one-click unsubscribe headers", () => {
  const message = composeMessage({ user_id: USER, to_email: "a@b.test", template: "signal-alert", category: "trade_alerts", variables: { ...sampleVariables("signal-alert"), signalUrl: "/ai-signals" } });
  assert.match(message.text, /View signal: http:\/\/localhost:3000\/ai-signals/);
  assert.match(message.headers["List-Unsubscribe"], /^<http:\/\/localhost:3000\/api\/email\/unsubscribe\?token=/);
  assert.equal(message.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  const account = composeMessage({ user_id: USER, to_email: "a@b.test", template: "verify-email", category: "transactional", variables: sampleVariables("verify-email") });
  assert.equal(account.headers, undefined);
});

test("the sender sends, retries failures with backoff, and skips withdrawn consent", async () => {
  const db = mailDb({ consents: { trade_alerts: true } });
  await queueEmail({ userId: USER, to: "a@b.test", template: "signal-alert", variables: sampleVariables("signal-alert"), dedupeKey: "1" }, db);
  const failing = await sendQueuedEmails({ db, send: async () => { throw new Error("HTTP 500"); } });
  assert.deepEqual(failing, { sent: 0, skipped: 0, retried: 1, failed: 0 });
  assert.equal(db.rows[0].status, "queued");
  const ok = await sendQueuedEmails({ db, send: async () => ({ delivered: true, providerId: "re_1" }) });
  assert.equal(ok.sent, 1);
  assert.equal(db.rows[0].status, "sent");
  assert.deepEqual([1, 2, 3, 4].map(retryDelayMinutes), [1, 2, 4, 8]);

  const withdrawn = mailDb({ consents: { trade_alerts: true } });
  await queueEmail({ userId: USER, to: "a@b.test", template: "signal-alert", variables: sampleVariables("signal-alert"), dedupeKey: "2" }, withdrawn);
  withdrawn.query = ((original) => async (sql, params) => (sql.includes("FROM consent_records") ? { rows: [{ kind: "trade_alerts", granted: false, version: "1", created_at: new Date() }] } : original(sql, params)))(withdrawn.query.bind(withdrawn));
  const result = await sendQueuedEmails({ db: withdrawn, send: async () => assert.fail("must not send") });
  assert.equal(result.skipped, 1);
});

test("bounces and complaints suppress; temporary bounces do not", async () => {
  const suppressed = [];
  const db = { async query(sql, params) { if (sql.includes("INSERT INTO email_suppressions")) suppressed.push(params); return { rows: [] }; } };
  assert.equal((await handleResendEvent({ type: "email.bounced", data: { to: ["X@y.test"], bounce: { type: "Transient" } } }, db)).suppressed, 0);
  await handleResendEvent({ type: "email.bounced", data: { to: ["X@y.test"], bounce: { type: "Permanent" } } }, db);
  await handleResendEvent({ type: "email.complained", data: { to: "z@y.test" } }, db);
  assert.deepEqual(suppressed.map((params) => [params[0], params[1]]), [["x@y.test", "bounce"], ["z@y.test", "complaint"]]);
});

// ---------------------------------------------------------------- notify + terms

test("notify respects the in-app preference and queues email only with consent", async () => {
  const calls = [];
  const db = {
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      calls.push(text.split(" ").slice(0, 3).join(" "));
      if (text.startsWith("SELECT in_app")) return { rows: [{ in_app: false }] };
      if (text.startsWith("SELECT email FROM auth_users")) return { rows: [{ email: "a@b.test" }] };
      if (text.startsWith("SELECT 1 FROM email_suppressions")) return { rows: [], rowCount: 0 };
      if (text.includes("FROM consent_records")) return { rows: [] };
      return { rows: [] };
    },
  };
  await notify(USER, { category: "trade_alerts", title: "Buy EUR/USD", dedupeKey: "s1", email: { template: "signal-alert", variables: sampleVariables("signal-alert") } }, db);
  assert.ok(!calls.includes("INSERT INTO notifications"), "in-app is off for this category");
  assert.ok(!calls.includes("INSERT INTO email_outbox"), "no consent, so no email");
});

test("terms: accounts that agreed to the dated text count as version 1; others must accept", async () => {
  const db = (legacy, consents = []) => ({
    async query(sql) {
      if (sql.includes("FROM consent_records")) return { rows: consents };
      return { rows: [{ terms_version: legacy, privacy_version: legacy }] };
    },
  });
  // Agreed to the first text: counts as version 1, so they are asked about version 2 and shown only its changes.
  const firstText = await termsStatus(USER, db("3 November 2026"));
  assert.equal(firstText.acceptedTerms, 1);
  assert.equal(firstText.needsReconsent, true);
  assert.deepEqual(firstText.changes.map((change) => change.termsVersion), [2]);
  assert.equal((await termsStatus(USER, db(null))).needsReconsent, true);
  const acceptedV1 = [
    { kind: "terms", granted: true, version: "1", created_at: new Date() },
    { kind: "privacy", granted: true, version: "1", created_at: new Date() },
  ];
  assert.equal((await termsStatus(USER, db(null, acceptedV1))).needsReconsent, true, "version 1 must accept version 2");
  const acceptedV2 = acceptedV1.map((row) => ({ ...row, version: "2" }));
  assert.equal((await termsStatus(USER, db(null, acceptedV2))).needsReconsent, false);
});

test("signup records the terms and each email choice, unticked meaning no", async () => {
  const consents = [];
  const deps = {
    signupEnabled: () => true,
    hashPassword: async () => "hash",
    createAccount: async () => ({ id: USER }),
    findAccountByEmail: async () => null,
    issueToken: async () => "token",
    verifyEmail: async () => null,
    resetPassword: async () => false,
    recordAttempt: async () => 1,
    sendEmail: async () => ({ delivered: false }),
    buildLink: (path, token) => `https://x${path}?token=${token}`,
    logError: () => {},
    recordConsent: async (userId, kind, decision) => consents.push([kind, decision.granted]),
  };
  const result = await signupFlow({ email: "new@trader.test", password: "a-long-enough-password", acceptTerms: true, emails: { tradeAlerts: true } }, "1.2.3.4", deps);
  assert.equal(result.status, 200);
  assert.deepEqual(consents, [["terms", true], ["privacy", true], ["trade_alerts", true], ["product_updates", false], ["marketing", false]]);
});
