import { NextResponse, type NextRequest } from "next/server";
import { handleResendEvent, verifyResendWebhook } from "@trademind/api/lib/mail/suppressions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Resend delivery events. Bounces and spam complaints add the address to the
 * suppression list. Configure in Resend: webhook URL /api/email/webhooks/resend,
 * events email.bounced and email.complained, secret in RESEND_WEBHOOK_SECRET.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "RESEND_WEBHOOK_SECRET is not configured." }, { status: 503 });
  const body = await request.text();
  const valid = verifyResendWebhook(
    { id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature") },
    body,
    secret,
  );
  if (!valid) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  try {
    const result = await handleResendEvent(JSON.parse(body));
    return NextResponse.json({ received: true, ...result });
  } catch (error) {
    console.error("Resend webhook could not be processed.", error);
    return NextResponse.json({ error: "Processing failed." }, { status: 500 });
  }
}
