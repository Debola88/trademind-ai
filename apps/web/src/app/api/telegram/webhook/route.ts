import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getPool } from "@trademind/api/lib/market-data-store";
import { telegramConfig } from "@trademind/api/lib/telegram/config";
import { handleTelegramUpdate, type TelegramUpdate } from "@trademind/api/lib/telegram/webhook";
import { readJson } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameSecret(given: string | null, expected: string) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Updates from Telegram (registered with scripts/telegram-set-webhook.mjs).
 * Telegram sends our secret in a header on every call; anything without it is refused.
 */
export async function POST(request: NextRequest) {
  const config = telegramConfig();
  if (!config) return NextResponse.json({ error: "Telegram is not configured." }, { status: 404 });
  if (!sameSecret(request.headers.get("x-telegram-bot-api-secret-token"), config.webhookSecret)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 401 });
  }
  const parsed = await readJson(request);
  if (parsed.response) return NextResponse.json({ ok: true });
  try {
    await handleTelegramUpdate(parsed.body as TelegramUpdate, { db: getPool(), config });
  } catch (error) {
    // Answer 200 anyway: Telegram retries failed updates, and repeating a
    // half-handled update would not help.
    console.error("A Telegram update could not be handled.", error);
  }
  return NextResponse.json({ ok: true });
}
