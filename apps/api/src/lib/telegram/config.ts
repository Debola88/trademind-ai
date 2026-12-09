// Telegram bot settings. The feature is hidden unless all three are set:
//   TELEGRAM_BOT_TOKEN       from @BotFather
//   TELEGRAM_BOT_USERNAME    the bot's @name, without the @
//   TELEGRAM_WEBHOOK_SECRET  a long random string; Telegram sends it back on every webhook call

export type TelegramConfig = { token: string; username: string; webhookSecret: string };

export function telegramConfig(env: NodeJS.ProcessEnv = process.env): TelegramConfig | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const username = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !username || !webhookSecret) return null;
  return { token, username, webhookSecret };
}

export const telegramEnabled = (env: NodeJS.ProcessEnv = process.env) => telegramConfig(env) !== null;

export type InlineButton = { text: string; callback_data: string };

/** The Approve / Skip buttons of an order waiting for approval (well under Telegram's 64-byte limit). */
export const approvalButtons = (intentId: string): InlineButton[] => [
  { text: "✅ Approve", callback_data: `ap:${intentId}` },
  { text: "Skip", callback_data: `sk:${intentId}` },
];

/** Calls the Bot API. Throws with Telegram's description when it refuses. */
export async function telegramApi<T = unknown>(
  config: TelegramConfig,
  method: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 10_000,
): Promise<T> {
  const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await response.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string; error_code?: number } | null;
  if (!data?.ok) {
    const error = new Error(data?.description ?? `Telegram ${method} failed (${response.status}).`) as Error & { code?: number };
    error.code = data?.error_code ?? response.status;
    throw error;
  }
  return data.result as T;
}
