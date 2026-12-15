import { NextRequest, NextResponse } from "next/server";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import { handlePaystackWebhook } from "@trademind/api/lib/billing/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Paystack's webhook endpoint. It uses no session: the request is trusted only
 * if its signature checks out against the raw body, so the body is read as
 * text, never parsed first.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const result = await handlePaystackWebhook(rawBody, request.headers.get("x-paystack-signature"), {
    secretKey: billingEnabled() ? (process.env.PAYSTACK_SECRET_KEY?.trim() || undefined) : undefined,
    // Monthly and annual Pro are separate plans at Paystack.
    planCode: billingEnabled()
      ? [process.env.PAYSTACK_PLAN_PRO?.trim(), process.env.PAYSTACK_PLAN_PRO_ANNUAL?.trim()].filter((code): code is string => Boolean(code))
      : undefined,
    seatPlanCode: billingEnabled() ? process.env.PAYSTACK_PLAN_SEAT?.trim() || undefined : undefined,
  });
  return NextResponse.json(result.body, { status: result.status });
}
