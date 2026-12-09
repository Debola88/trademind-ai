// Points the Telegram bot at this site's webhook. Run once after deploying,
// and again if the site address or the webhook secret changes:
//
//   TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... NEXT_PUBLIC_SITE_URL=https://your-site node scripts/telegram-set-webhook.mjs
//
// The values must be the same ones set on the server (Vercel environment variables).
// Add --delete to remove the webhook (the bot then stops answering).

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const site = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
const remove = process.argv.includes("--delete");

if (!token || (!remove && (!secret || !site))) {
  console.error("Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and NEXT_PUBLIC_SITE_URL first.");
  process.exit(1);
}
if (!remove && !/^[A-Za-z0-9_-]{24,256}$/.test(secret)) {
  console.error("TELEGRAM_WEBHOOK_SECRET must be 24-256 characters of A-Z, a-z, 0-9, _ or -. Example: openssl rand -hex 32");
  process.exit(1);
}
if (!remove && !site.startsWith("https://")) {
  console.error("Telegram only calls https addresses. Use the public site address.");
  process.exit(1);
}

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

try {
  if (remove) {
    await call("deleteWebhook", { drop_pending_updates: true });
    console.log("Webhook removed.");
  } else {
    await call("setWebhook", {
      url: `${site}/api/telegram/webhook`,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: true,
    });
    await call("setMyCommands", {
      commands: [
        { command: "status", description: "What is running and waiting for approval" },
        { command: "stop", description: "Disconnect this chat from CorraTrade" },
      ],
    });
    const info = await call("getWebhookInfo", {});
    console.log(`Webhook set: ${info.url}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
