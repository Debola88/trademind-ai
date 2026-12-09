import { NextResponse, type NextRequest } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { telegramConfig } from "@trademind/api/lib/telegram/config";
import { createLinkCode, linkedChat, LINK_CODE_MINUTES, unlinkTelegram } from "@trademind/api/lib/telegram/links";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const UNAVAILABLE = "Telegram settings are temporarily unavailable.";

/** Whether Telegram is offered, included in the plan, and linked. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const config = telegramConfig();
  if (!config) return NextResponse.json({ enabled: false }, { headers: noStore });
  try {
    const linked = await linkedChat(auth.user.id);
    return NextResponse.json(
      { enabled: true, included: getEntitlements(auth.user).limits.telegramAlerts, linked: linked ? { username: linked.username, linkedAt: linked.linkedAt } : null },
      { headers: noStore },
    );
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** A one-time link that opens the bot and connects this account. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const config = telegramConfig();
  if (!config) return NextResponse.json({ error: "Telegram alerts are not available yet." }, { status: 404 });
  if (!getEntitlements(auth.user).limits.telegramAlerts) {
    return NextResponse.json({ error: "Telegram alerts are part of Pro." }, { status: 403 });
  }
  try {
    const code = await createLinkCode(auth.user.id);
    return NextResponse.json({ url: `https://t.me/${config.username}?start=${code}`, expiresInMinutes: LINK_CODE_MINUTES }, { headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** Disconnects Telegram. */
export async function DELETE(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    await unlinkTelegram(auth.user.id);
    return NextResponse.json({ success: true }, { headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
