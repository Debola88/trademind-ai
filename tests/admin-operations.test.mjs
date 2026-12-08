import assert from "node:assert/strict";
import test from "node:test";
import { segmentSql } from "../apps/web/src/lib/server/notification-flows.ts";
import { parseRows } from "../apps/web/src/lib/admin/parse-rows.ts";
import { FeedbackError, sendFeedback } from "../apps/api/src/lib/feedback.ts";
import { createAnnouncement } from "../apps/api/src/lib/admin/announcements.ts";
import { AdminError } from "../apps/api/src/lib/admin/users.ts";

// ---------------------------------------------------------------- broadcast audience

test("broadcast segments add only whitelisted, parameterised filters", () => {
  assert.deepEqual(segmentSql({}, 2), { sql: "", params: [] });
  const pro = segmentSql({ plan: "pro" }, 2);
  assert.match(pro.sql, /u\.plan = 'pro'/);
  assert.deepEqual(pro.params, []);
  const mixed = segmentSql({ plan: "free", activeWithinDays: 30, country: "NG" }, 5);
  assert.match(mixed.sql, /\$5::int/);
  assert.match(mixed.sql, /u\.country = \$6/);
  assert.deepEqual(mixed.params, [30, "NG"]);
});

test("broadcast segments ignore anything that is not a known value", () => {
  const sneaky = segmentSql({ plan: "pro' OR 1=1 --", activeWithinDays: "7; DROP TABLE auth_users", country: "ng'); --" }, 2);
  assert.deepEqual(sneaky, { sql: "", params: [] });
  assert.deepEqual(segmentSql({ activeWithinDays: 0 }, 2).params, []);
  assert.deepEqual(segmentSql({ activeWithinDays: 400 }, 2).params, []);
});

// ---------------------------------------------------------------- bulk create

test("pasted rows are read with or without a header, from CSV or a spreadsheet", () => {
  const withHeader = parseRows("Email,Username,Plan,Until\nada@example.com,@Ada_FX,comp,2027-01-31\nbola@example.com,bola,,");
  assert.equal(withHeader.length, 2);
  assert.deepEqual(withHeader[0], { email: "ada@example.com", username: "ada_fx", displayName: undefined, country: undefined, plan: "comp", until: "2027-01-31T23:59:59.000Z" });
  assert.equal(withHeader[1].plan, "free");
  assert.equal(withHeader[1].until, undefined);

  const tabbed = parseRows("ada@example.com\tada\tAda Lovelace\tGB\tpro\t");
  assert.deepEqual(tabbed[0], { email: "ada@example.com", username: "ada", displayName: "Ada Lovelace", country: "GB", plan: "pro", until: undefined });
});

test("an unreadable date is passed on so only that row is refused", () => {
  const rows = parseRows("email,username,plan,until\nada@example.com,ada,comp,next month\nbola@example.com,bola,comp,none");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].until, "next month");
  assert.equal(rows[1].until, "none");
});

// ---------------------------------------------------------------- feedback

function fakeDb(sentToday = 0) {
  const calls = [];
  return {
    calls,
    async query(text, params) {
      calls.push({ text, params });
      if (text.startsWith("SELECT COUNT(*)")) return { rows: [{ n: sentToday }] };
      if (text.startsWith("INSERT INTO feedback")) return { rows: [{ id: "f1" }] };
      throw new Error(`unexpected query: ${text}`);
    },
  };
}

test("feedback is saved with its kind and page, and the email is lower-cased", async () => {
  const db = fakeDb();
  assert.deepEqual(await sendFeedback({ id: "u1", email: "Ada@Example.com" }, { kind: "problem", body: "  It broke  ", page: "/backtesting" }, db), { id: "f1" });
  const insert = db.calls.find((call) => call.text.startsWith("INSERT"));
  assert.deepEqual(insert.params, ["u1", "ada@example.com", "problem", "It broke", "/backtesting"]);
});

test("feedback refuses empty or overlong messages, odd kinds become 'other', and 10 a day is the limit", async () => {
  await assert.rejects(sendFeedback({ id: "u1", email: "a@b.c" }, { body: "   " }, fakeDb()), FeedbackError);
  await assert.rejects(sendFeedback({ id: "u1", email: "a@b.c" }, { body: "x".repeat(4001) }, fakeDb()), FeedbackError);
  await assert.rejects(sendFeedback({ id: "u1", email: "a@b.c" }, { body: "hi" }, fakeDb(10)), /a lot today/);
  const db = fakeDb();
  await sendFeedback({ id: "u1", email: "a@b.c" }, { kind: "<script>", body: "hi", page: "https://evil.example" }, db);
  const insert = db.calls.find((call) => call.text.startsWith("INSERT"));
  assert.equal(insert.params[2], "other");
  assert.equal(insert.params[4], null);
});

// ---------------------------------------------------------------- announcements

test("announcements need text, an end after the start, and a link inside the app", async () => {
  const db = { async query() { return { rows: [{ id: "a1" }] }; } };
  const later = new Date(Date.now() + 86_400_000).toISOString();
  await assert.rejects(createAnnouncement({ body: "", endsAt: later }, "o", db), AdminError);
  await assert.rejects(createAnnouncement({ body: "Hi" }, "o", db), /stops showing/);
  await assert.rejects(createAnnouncement({ body: "Hi", endsAt: new Date(Date.now() - 1000).toISOString() }, "o", db), /stops showing/);
  await assert.rejects(createAnnouncement({ body: "Hi", endsAt: later, link: "https://evil.example" }, "o", db), /page in the app/);
  assert.deepEqual(await createAnnouncement({ body: "Hi", endsAt: later, link: "/billing" }, "o", db), { id: "a1" });
});
