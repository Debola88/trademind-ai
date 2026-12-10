import assert from "node:assert/strict";
import test from "node:test";
import { containsLink, extractMentions, messageParts, prepareMessage, usernameProblem } from "../packages/shared/src/community/rules.mjs";
import { CommunityError, postMessage, setProfile } from "../apps/api/src/lib/community/store.ts";

// ---------------------------------------------------------------- rules

test("usernames: format, reserved words and lookalikes", () => {
  assert.equal(usernameProblem("ada_fx"), null);
  assert.equal(usernameProblem("Ada_FX"), null, "input is lower-cased");
  assert.match(usernameProblem("ab"), /3 to 20/);
  assert.match(usernameProblem("ada-fx"), /lowercase letters, numbers and underscores/);
  assert.match(usernameProblem("_ada"), /Underscores/);
  assert.match(usernameProblem("12345"), /at least one letter/);
  for (const name of ["admin", "support", "corratrade", "corratrade_official", "moderator1"]) assert.match(usernameProblem(name), /reserved/, name);
});

test("mentions: @names once each, never email addresses", () => {
  assert.deepEqual(extractMentions("thanks @Ada_fx and @bob! write to a@b.com, @ada_fx"), ["ada_fx", "bob"]);
  assert.deepEqual(messageParts("hi @bob."), [{ type: "text", value: "hi " }, { type: "mention", value: "bob" }, { type: "text", value: "." }]);
});

test("links are spotted, prices and pairs are not", () => {
  assert.equal(containsLink("join https://t.me/signals"), true);
  assert.equal(containsLink("see mysignals.io now"), true);
  assert.equal(containsLink("EUR/USD broke 1.0850, stop at 1.0820"), false);
});

test("messages are trimmed and capped", () => {
  assert.deepEqual(prepareMessage("  hello\n\n\n\nthere  "), { ok: true, body: "hello\n\nthere" });
  assert.equal(prepareMessage("x".repeat(4001)).ok, false);
});

// ---------------------------------------------------------------- posting rules

const ME = "11111111-1111-1111-1111-111111111111";
const CHANNEL = "33333333-3333-3333-3333-333333333333";

function fakeDb({ username = "ada_fx", role = "user", banned = null, readOnly = false, kind = "public", recentPosts = 0, joinedHoursAgo = 100, blocked = false, connection = "accepted", taken = [], held = [], changedRecently = false } = {}) {
  const inserted = [];
  const writes = [];
  return {
    inserted,
    writes,
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, " ").trim();
      if (text.startsWith("SELECT EXISTS (SELECT 1 FROM auth_users WHERE username")) {
        return { rows: [{ taken: taken.includes(params[0]), held: held.includes(params[0]) }] };
      }
      if (text.startsWith("SELECT requester_id, status FROM user_connections")) {
        return { rows: connection ? [{ requester_id: ME, status: connection }] : [] };
      }
      if (text.startsWith("INSERT INTO username_holds") || text.startsWith("DELETE FROM username_holds")) {
        writes.push([text.split(" ").slice(0, 3).join(" "), params]);
        return { rows: [] };
      }
      if (text.startsWith("SELECT id, username, display_name, bio, role")) {
        return { rows: [{ id: ME, username, display_name: null, bio: null, role, community_banned_until: banned, created_at: new Date(), permissions: role === "moderator" ? ["community.view", "community.moderate"] : null }] };
      }
      if (text.startsWith("SELECT c.id, c.kind,")) return { rows: [{ id: CHANNEL, kind, read_only: readOnly, member: true }] };
      if (text.startsWith("SELECT name FROM channels WHERE id = $1 AND read_only")) return { rows: readOnly ? [{ name: "announcements" }] : [] };
      if (text.startsWith("SELECT user_id FROM channel_members")) return { rows: [{ user_id: "other" }] };
      if (text.startsWith("SELECT 1 FROM user_blocks")) return { rows: blocked ? [{}] : [], rowCount: blocked ? 1 : 0 };
      if (text.startsWith("SELECT (SELECT COUNT(*) FROM messages")) {
        return { rows: [{ count: String(recentPosts), joined: new Date(Date.now() - joinedHoursAgo * 3_600_000) }] };
      }
      if (text.startsWith("INSERT INTO messages")) {
        inserted.push(params);
        return { rows: [{ id: "m1", created_at: new Date() }] };
      }
      if (text.startsWith("INSERT INTO channel_members")) return { rows: [] };
      if (text.startsWith("UPDATE notifications SET read_at")) return { rows: [] };
      if (text.startsWith("SELECT * FROM (")) {
        // The poster's own trades only: anything else is not found.
        if (params[0] !== ME || params[2] !== "44444444-4444-4444-4444-444444444444") return { rows: [] };
        return {
          rows: [{
            source: "paper", id: params[2], symbol: "EUR/USD", side: "long", status: "closed", entry: "1.0935", exit: "1.0995", stop: "1.0905", target: "1.0995",
            pnl: "180", risk: "90", opened_at: new Date("2026-11-20T10:00:00Z"), closed_at: new Date("2026-11-21T09:00:00Z"), strategy_name: "Pullback",
          }],
        };
      }
      if (text.startsWith("SELECT username_changed_at")) return { rows: [{ recent: changedRecently }] };
      if (text.startsWith("UPDATE auth_users SET username")) {
        if (params[1] === "taken_name") throw Object.assign(new Error("duplicate"), { code: "23505" });
        writes.push(["UPDATE username", params]);
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${text.slice(0, 80)}`);
    },
  };
}

const refused = (pattern, status) => (error) => error instanceof CommunityError && pattern.test(error.message) && (status === undefined || error.status === status);

test("posting needs a username, and is refused while suspended", async () => {
  await assert.rejects(postMessage(ME, CHANNEL, { body: "hi" }, fakeDb({ username: null })), refused(/username/, 409));
  await assert.rejects(postMessage(ME, CHANNEL, { body: "hi" }, fakeDb({ banned: new Date(Date.now() + 3_600_000) })), refused(/cannot post until/, 403));
});

test("read-only channels accept posts from moderators only", async () => {
  await assert.rejects(postMessage(ME, CHANNEL, { body: "hi" }, fakeDb({ readOnly: true })), refused(/team posts/, 403));
  const db = fakeDb({ readOnly: true, role: "superadmin" });
  await postMessage(ME, CHANNEL, { body: "New feature" }, db);
  assert.equal(db.inserted.length, 1);
});

test("rate limits, links from new accounts and blocked DMs are refused", async () => {
  await assert.rejects(postMessage(ME, CHANNEL, { body: "spam" }, fakeDb({ recentPosts: 8 })), refused(/quickly/, 429));
  await assert.rejects(postMessage(ME, CHANNEL, { body: "join www.bestsignals.io" }, fakeDb({ joinedHoursAgo: 2 })), refused(/first day/, 403));
  await assert.rejects(postMessage(ME, CHANNEL, { body: "hi" }, fakeDb({ kind: "dm", blocked: true })), refused(/cannot message/, 403));
  const established = fakeDb({ joinedHoursAgo: 48 });
  await postMessage(ME, CHANNEL, { body: "my notes are on example.com" }, established);
  assert.equal(established.inserted.length, 1);
});

test("an empty message is refused; usernames are unique and checked before saving", async () => {
  await assert.rejects(postMessage(ME, CHANNEL, { body: "   " }, fakeDb()), refused(/Write a message/, 400));
  // Lost in a race with someone else between the check and the save.
  await assert.rejects(setProfile(ME, { username: "taken_name" }, fakeDb({ username: null })), refused(/already exists/, 409));
  await assert.rejects(setProfile(ME, { username: "bob_fx" }, fakeDb({ username: null, taken: ["bob_fx"] })), refused(/already exists/, 409));
  await assert.rejects(setProfile(ME, { username: "admin" }, fakeDb({ username: null })), refused(/reserved/, 400));
});

test("usernames can be changed; the old one is held for its owner", async () => {
  const db = fakeDb({ username: "ada_fx" });
  await setProfile(ME, { username: "ada_trades" }, db);
  // Earlier holds are released, the old name is held before it is given up, then the rename.
  assert.deepEqual(db.writes.map(([what, params]) => [what, params.slice(0, 2)]), [
    ["DELETE FROM username_holds", [ME, "ada_fx"]],
    ["INSERT INTO username_holds", ["ada_fx", ME]],
    ["UPDATE username", [ME, "ada_trades"]],
  ]);
  // Once a day at most, unless staff set it from the admin console.
  await assert.rejects(setProfile(ME, { username: "ada_again" }, fakeDb({ username: "ada_fx", changedRecently: true })), refused(/once a day/, 429));
  const byStaff = fakeDb({ username: "ada_fx", changedRecently: true });
  await setProfile(ME, { username: "ada_again" }, byStaff, { byStaff: true });
  assert.ok(byStaff.writes.some(([what]) => what === "UPDATE username"));
  // Saving the same name again changes nothing.
  const same = fakeDb({ username: "ada_fx" });
  await setProfile(ME, { username: "ada_fx" }, same);
  assert.deepEqual(same.writes, []);
  // A name another trader just gave up is not free yet.
  await assert.rejects(setProfile(ME, { username: "old_name" }, fakeDb({ held: ["old_name"] })), refused(/given up/, 409));
});

test("direct messages need an accepted connection at every message", async () => {
  for (const connection of [null, "requested"]) {
    await assert.rejects(postMessage(ME, CHANNEL, { body: "hi" }, fakeDb({ kind: "dm", connection })), refused(/no longer connected/, 403), String(connection));
  }
  // Connected: the message is saved. (The notification that follows needs
  // tables this fake does not simulate, so its error is ignored here.)
  const connected = fakeDb({ kind: "dm", connection: "accepted" });
  await postMessage(ME, CHANNEL, { body: "hi" }, connected).catch((error) => assert.match(error.message, /notification_preferences/));
  assert.equal(connected.inserted.length, 1);
});

test("someone counts as online for two minutes after their last heartbeat", async () => {
  const { isOnline, ONLINE_WINDOW_MS, PRESENCE_HEARTBEAT_MS } = await import("../packages/shared/src/community/rules.mjs");
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.ok(ONLINE_WINDOW_MS >= 2 * PRESENCE_HEARTBEAT_MS, "one missed heartbeat does not show someone offline");
  assert.equal(isOnline("2026-12-07T11:59:00Z", now), true);
  assert.equal(isOnline("2026-12-07T11:58:00Z", now), true);
  assert.equal(isOnline("2026-12-07T11:57:59Z", now), false);
  assert.equal(isOnline(null, now), false);
  assert.equal(isOnline("not a time", now), false);
});

test("a shared trade carries prices and R, never money amounts, and only the poster's own trades can be shared", async () => {
  const db = fakeDb();
  await postMessage(ME, CHANNEL, { body: "", shareTrade: { source: "paper", id: "44444444-4444-4444-4444-444444444444" } }, db);
  const attachment = JSON.parse(db.inserted[0][4]);
  assert.equal(attachment.type, "trade");
  assert.equal(attachment.r, 2, "+180 on 90 risked is +2R");
  assert.equal(attachment.exit, 1.0995);
  assert.equal(attachment.strategyName, "Pullback");
  assert.equal("pnl" in attachment || "risk" in attachment || "units" in attachment || "sizeLots" in attachment, false, "no amounts or sizes");

  await assert.rejects(postMessage(ME, CHANNEL, { body: "", shareTrade: { source: "paper", id: "55555555-5555-5555-5555-555555555555" } }, fakeDb()), refused(/not found/, 404));
  await assert.rejects(
    postMessage(ME, CHANNEL, { body: "x", shareStrategyId: "66666666-6666-6666-6666-666666666666", shareTrade: { source: "paper", id: "44444444-4444-4444-4444-444444444444" } }, fakeDb()),
    refused(/not both/, 400),
  );
});
