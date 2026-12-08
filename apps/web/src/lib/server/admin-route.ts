import { NextResponse, type NextRequest } from "next/server";
import { recordAdminAction } from "@trademind/api/lib/admin-audit";
import type { AuthUser } from "@trademind/api/lib/auth";
import type { FlowResult } from "./account-flows";
import { adminRefusal, clientIp, readJson, requireUser } from "./http";

const noStore = { "Cache-Control": "private, no-store" };

/** How long a confirmed authenticator code covers sensitive actions. */
export const STEP_UP_WINDOW_MS = 10 * 60_000;

/** True when the session confirmed its authenticator code recently enough. */
export function hasFreshStepUp(user: Pick<AuthUser, "stepUpAt">, nowMs = Date.now()) {
  const at = user.stepUpAt ? Date.parse(user.stepUpAt) : Number.NaN;
  return Number.isFinite(at) && nowMs - at >= 0 && nowMs - at <= STEP_UP_WINDOW_MS;
}

/** What an admin flow may return: a response, and (for writes) what to record in the audit log. */
export type AdminFlowResult = FlowResult & { audit?: { action: string; target?: string | null; detail?: unknown } };

/**
 * The shape of every admin API route: a signed-in staff member (or the
 * superadmin) holding `permission`, with two-step sign-in on; optionally a
 * fresh authenticator confirmation (`stepUp`); the JSON body when asked; and
 * any `audit` the flow returns written to the admin audit log.
 */
export async function adminRoute(
  request: NextRequest,
  permission: string,
  run: (user: AuthUser, body: unknown) => Promise<AdminFlowResult>,
  { unavailable = "That could not be done right now.", readBody = false, stepUp = false }: { unavailable?: string; readBody?: boolean; stepUp?: boolean } = {},
) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const refusal = await adminRefusal(auth.user, permission);
  if (refusal) return NextResponse.json(refusal.body, { status: refusal.status, headers: noStore });
  if (stepUp && !hasFreshStepUp(auth.user)) {
    return NextResponse.json(
      { error: "Confirm your authenticator code to do this.", code: "STEP_UP_REQUIRED" },
      { status: 403, headers: noStore },
    );
  }
  let body: unknown;
  if (readBody) {
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    body = parsed.body;
  }
  try {
    const result = await run(auth.user, body);
    if (result.audit && result.status < 300) {
      await recordAdminAction(auth.user, { ...result.audit, ip: clientIp(request) });
    }
    return NextResponse.json(result.body, { status: result.status, headers: noStore });
  } catch (error) {
    console.error(unavailable, error);
    return NextResponse.json({ error: unavailable }, { status: 503, headers: noStore });
  }
}
