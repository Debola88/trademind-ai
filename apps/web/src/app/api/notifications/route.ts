import { NextResponse, type NextRequest } from "next/server";
import { readJson, requireUser } from "../../../lib/server/http";
import { clearNotificationsFlow, markReadFlow, notificationsFlow } from "../../../lib/server/notification-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = "Notifications are temporarily unavailable.";
const noStore = { "Cache-Control": "private, no-store" };

/** The bell: the newest notifications and the unread count. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await notificationsFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** Mark as read: { ids: [...] } or { all: true }. */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  try {
    const result = await markReadFlow(auth.user, parsed.body);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}

/** Clear: hides every notification from the bell. */
export async function DELETE(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const result = await clearNotificationsFlow(auth.user);
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(UNAVAILABLE, error);
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
