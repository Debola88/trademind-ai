import assert from "node:assert/strict";
import test from "node:test";
import { handleTelegramUpdate } from "../apps/api/src/lib/telegram/webhook.ts";
import { approvalButtons, telegramConfig } from "../apps/api/src/lib/telegram/config.ts";

const config = { token: "123:abc", username: "CorraBot", webhookSecret: "s".repeat(32) };
const INTENT = "11111111-2222-3333-4444-555555555555";

/** A fake Telegram: records each Bot API call. */
function fakeTelegram() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ method: url.split("/").pop(), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }), { status: 200 });
  };
  return { calls, fetchImpl };
}

/** A fake database where chat 777 is linked to user u1. */
function fakeDb({ linkedChat = 777, codeUser = null } = {}) {
  const queries = [];
  return {
    queries,
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (/FROM telegram_links WHERE chat_id/.test(sql)) return { rows: params[0] === linkedChat ? [{ user_id: "u1" }] : [], rowCount: 1 };
      if (/UPDATE telegram_link_codes SET used_at/.test(sql)) return { rows: codeUser ? [{ user_id: codeUser }] : [], rowCount: codeUser ? 1 : 0 };
      return { rows: [], rowCount: 1 };
    },
  };
}

const button = (chatId, data, chatType = "private") => ({
  callback_query: { id: "cb1", from: { id: chatId }, data, message: { message_id: 5, chat: { id: chatId, type: chatType }, text: "Approve buy EUR/USD?" } },
});

test("Approve from the linked chat decides the order as its owner, then updates the message", async () => {
  const telegram = fakeTelegram();
  const decided = [];
  await handleTelegramUpdate(button(777, `ap:${INTENT}`), {
    db: fakeDb(),
    config,
    fetchImpl: telegram.fetchImpl,
    decide: async (_db, userId, intentId, decision) => {
      decided.push({ userId, intentId, decision });
      return { ok: true };
    },
  });
  assert.deepEqual(decided, [{ userId: "u1", intentId: INTENT, decision: "approve" }]);
  assert.deepEqual(telegram.calls.map((call) => call.method), ["answerCallbackQuery", "editMessageText"]);
  assert.match(telegram.calls[1].body.text, /Approved/);
});

test("a second tap reports the order is no longer waiting (the order logic decides once)", async () => {
  const telegram = fakeTelegram();
  await handleTelegramUpdate(button(777, `sk:${INTENT}`), {
    db: fakeDb(),
    config,
    fetchImpl: telegram.fetchImpl,
    decide: async () => ({ ok: false, reason: "This order is no longer waiting for a decision." }),
  });
  assert.match(telegram.calls[0].body.text, /no longer waiting/);
});

test("buttons from an unlinked chat, a group, or with bad data do nothing", async () => {
  for (const update of [button(999, `ap:${INTENT}`), button(777, `ap:${INTENT}`, "group"), button(777, "ap:not-a-uuid"), button(777, "zz:x")]) {
    const telegram = fakeTelegram();
    let decided = false;
    await handleTelegramUpdate(update, {
      db: fakeDb(),
      config,
      fetchImpl: telegram.fetchImpl,
      decide: async () => {
        decided = true;
        return { ok: true };
      },
    });
    assert.equal(decided, false);
    assert.equal(telegram.calls[0].method, "answerCallbackQuery");
  }
});

test("/start links with a valid code and explains an expired one", async () => {
  const good = fakeTelegram();
  const db = fakeDb({ codeUser: "u2" });
  await handleTelegramUpdate({ message: { message_id: 1, chat: { id: 4242, type: "private" }, from: { id: 4242, username: "ade" }, text: `/start ${"A".repeat(32)}` } }, { db, config, fetchImpl: good.fetchImpl });
  assert.match(good.calls[0].body.text, /^Connected/);
  assert.ok(db.queries.some((q) => /INSERT INTO telegram_links/.test(q.sql) && q.params[0] === "u2" && q.params[1] === 4242));

  const expired = fakeTelegram();
  await handleTelegramUpdate({ message: { message_id: 1, chat: { id: 4242, type: "private" }, text: `/start ${"B".repeat(32)}` } }, { db: fakeDb(), config, fetchImpl: expired.fetchImpl });
  assert.match(expired.calls[0].body.text, /expired or was already used/);

  // A malformed code is refused without touching the database.
  const silly = fakeDb();
  const reply = fakeTelegram();
  await handleTelegramUpdate({ message: { message_id: 1, chat: { id: 4242, type: "private" }, text: "/start x';--" } }, { db: silly, config, fetchImpl: reply.fetchImpl });
  assert.equal(silly.queries.length, 0);
});

test("messages in groups are ignored", async () => {
  const telegram = fakeTelegram();
  await handleTelegramUpdate({ message: { message_id: 1, chat: { id: -100, type: "supergroup" }, text: "/status" } }, { db: fakeDb(), config, fetchImpl: telegram.fetchImpl });
  assert.equal(telegram.calls.length, 0);
});

test("approval buttons fit Telegram's 64-byte limit; Telegram stays off until fully configured", () => {
  for (const item of approvalButtons(INTENT)) assert.ok(Buffer.byteLength(item.callback_data) <= 64);
  assert.equal(telegramConfig({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_BOT_USERNAME: "b" }), null);
  assert.deepEqual(telegramConfig({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_BOT_USERNAME: "@b", TELEGRAM_WEBHOOK_SECRET: "x" }), { token: "t", username: "b", webhookSecret: "x" });
});

test("commands picked from the menu (/status@BotName) work", async () => {
  const telegram = fakeTelegram();
  const linked = fakeDb();
  const db = {
    async query(sql, params = []) {
      if (/FROM strategy_deployments WHERE user_id/.test(sql)) return { rows: [{ running: "2", waiting: "1" }], rowCount: 1 };
      return linked.query(sql, params);
    },
  };
  await handleTelegramUpdate({ message: { message_id: 1, chat: { id: 777, type: "private" }, text: "/status@CorraBot" } }, { db, config, fetchImpl: telegram.fetchImpl });
  assert.match(telegram.calls[0].body.text, /Running strategies: 2/);
});
