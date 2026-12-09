// What the bot does with each update Telegram sends to the webhook.
//
//   /start <code>  links this chat to the account that made the code
//   /stop          unlinks it
//   /status        what is running and waiting for approval
//   Approve / Skip buttons on an approval request decide that order, through
//   the same decideIntent() the web app uses, so every check still applies.
//
// Only private chats are served. A button only works from the chat linked to
// the order's owner: decideIntent() matches the order to that user.

import type { PoolClient } from "pg";
import { getPool } from "../market-data-store";
import { decideIntent } from "../execution/service";
import { claimLinkCode, unlinkTelegram, userForChat } from "./links";
import { markMessageDecided } from "./send";
import { telegramApi, type TelegramConfig } from "./config";

type Db = Pick<PoolClient, "query">;

type Chat = { id: number; type: string };
type Message = { message_id: number; chat: Chat; text?: string; from?: { id: number; username?: string } };
export type TelegramUpdate = {
  update_id?: number;
  message?: Message;
  callback_query?: { id: string; from: { id: number }; data?: string; message?: Message & { text?: string } };
};

export type WebhookDeps = {
  db: Db;
  config: TelegramConfig;
  fetchImpl?: typeof fetch;
  decide?: (db: Db, userId: string, intentId: string, decision: "approve" | "reject") => Promise<{ ok: true } | { ok: false; reason: string }>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleTelegramUpdate(update: TelegramUpdate, deps: WebhookDeps) {
  const { db, config, fetchImpl = fetch } = deps;
  const reply = (chatId: number, text: string) => telegramApi(config, "sendMessage", { chat_id: chatId, text, disable_web_page_preview: true }, fetchImpl).catch(() => undefined);

  if (update.callback_query) {
    const query = update.callback_query;
    const answer = (text: string) => telegramApi(config, "answerCallbackQuery", { callback_query_id: query.id, text: text.slice(0, 190) }, fetchImpl).catch(() => undefined);
    const chat = query.message?.chat;
    const match = /^(ap|sk):(.+)$/.exec(query.data ?? "");
    if (!chat || chat.type !== "private" || !match || !UUID.test(match[2])) return answer("This button is not valid any more.");
    const userId = await userForChat(chat.id, db);
    if (!userId) return answer("This chat is not connected to a CorraTrade account.");
    const decision = match[1] === "ap" ? "approve" : "reject";
    const decide = deps.decide ?? ((d, u, i, choice) => decideIntent(d, u, i, choice));
    const result = await decide(db, userId, match[2], decision);
    const outcome = result.ok
      ? decision === "approve" ? "✅ Approved. The order was sent to your broker." : "Skipped. No order was placed."
      : `Not done: ${result.reason}`;
    await answer(outcome);
    if (query.message) await markMessageDecided(config, chat.id, query.message.message_id, query.message.text ?? "", outcome, fetchImpl);
    return;
  }

  const message = update.message;
  if (!message?.text || message.chat.type !== "private") return;
  const chatId = message.chat.id;
  const [rawCommand, argument] = message.text.trim().split(/\s+/, 2);
  // Commands picked from the menu can arrive as "/status@BotName".
  const command = rawCommand.split("@")[0].toLowerCase();

  if (command === "/start") {
    if (!argument) {
      return reply(chatId, "Hi! To get CorraTrade alerts here, open CorraTrade → Settings → Notifications and press “Connect Telegram”.");
    }
    const userId = await claimLinkCode(argument, chatId, message.from?.username ?? null, db);
    return reply(
      chatId,
      userId
        ? "Connected. Your CorraTrade signals, trade approvals and Challenge Guard warnings will arrive here. Send /stop to disconnect."
        : "That link has expired or was already used. In CorraTrade, open Settings → Notifications and press “Connect Telegram” again.",
    );
  }
  if (command === "/stop") {
    const userId = await userForChat(chatId, db);
    if (userId) await unlinkTelegram(userId, db);
    return reply(chatId, userId ? "Disconnected. You will not get CorraTrade messages here any more." : "This chat is not connected.");
  }
  if (command === "/status") {
    const userId = await userForChat(chatId, db);
    if (!userId) return reply(chatId, "This chat is not connected. Open CorraTrade → Settings → Notifications to connect it.");
    const counts = await db.query<{ running: string; waiting: string }>(
      `SELECT (SELECT COUNT(*) FROM strategy_deployments WHERE user_id = $1 AND status = 'active')::text AS running,
              (SELECT COUNT(*) FROM order_intents WHERE user_id = $1 AND state = 'pending_approval' AND (expires_at IS NULL OR expires_at > now()))::text AS waiting`,
      [userId],
    );
    const row = counts.rows[0];
    return reply(chatId, `Running strategies: ${row?.running ?? 0}\nOrders waiting for your approval: ${row?.waiting ?? 0}`);
  }
  return reply(chatId, "Commands: /status, /stop. Alerts and approval buttons arrive here automatically.");
}

export const defaultWebhookDb = () => getPool();
