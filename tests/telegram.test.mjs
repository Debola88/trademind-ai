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

// ---------------------------------------------------------------- announcements

test("an announcement is queued once per eligible user, the poster skipped, and the first ones sent at once", async () => {
  const saved = { ...process.env };
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: config.token, TELEGRAM_BOT_USERNAME: config.username, TELEGRAM_WEBHOOK_SECRET: config.webhookSecret });
  try {
    const { broadcastTelegram } = await import("../apps/api/src/lib/telegram/send.ts");
    const telegram = fakeTelegram();
    const outbox = new Map();
    const db = {
      queries: [],
      async query(sql, params = []) {
        const text = sql.replace(/\s+/g, " ").trim();
        this.queries.push({ text, params });
        if (text.startsWith("INSERT INTO telegram_outbox (user_id, text, buttons, dedupe_key) SELECT")) {
          // Two linked, eligible users besides the poster.
          const rows = ["o1", "o2"].map((id, index) => (outbox.set(id, { id, user_id: `u${index + 1}`, text: params[0], chat_id: String(100 + index) }), { id }));
          return { rows };
        }
        if (text.startsWith("UPDATE telegram_outbox AS o SET attempts")) {
          const row = outbox.get(params[0]);
          return { rows: row ? [{ ...row, buttons: null, attempts: 1 }] : [] };
        }
        if (text.startsWith("SELECT 1 FROM telegram_links AS l")) return { rows: [{}], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      },
    };
    const result = await broadcastTelegram("product_updates", { text: "📣 New: Edit limits", dedupeKey: "announcement:m1" }, { skipUserId: "poster", db, fetchImpl: telegram.fetchImpl });
    assert.deepEqual(result, { queued: 2, sentNow: 2 });
    const insert = db.queries.find((query) => query.text.startsWith("INSERT INTO telegram_outbox"));
    assert.deepEqual(insert.params.slice(1), ["announcement:m1", "product_updates", "poster"]);
    assert.match(insert.text, /COALESCE\(np\.telegram, true\)/, "users who switched the category off are left out");
    assert.deepEqual(telegram.calls.map((call) => [call.method, call.body.chat_id, call.body.text]), [["sendMessage", 100, "📣 New: Edit limits"], ["sendMessage", 101, "📣 New: Edit limits"]]);
  } finally {
    for (const key of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "TELEGRAM_WEBHOOK_SECRET"]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test("without Telegram set up, an announcement broadcast does nothing and never fails", async () => {
  const { broadcastTelegram } = await import("../apps/api/src/lib/telegram/send.ts");
  const db = { async query() { throw new Error("should not be called"); } };
  assert.deepEqual(await broadcastTelegram("product_updates", { text: "x", dedupeKey: "k" }, { db }), { queued: 0, sentNow: 0 });
});
