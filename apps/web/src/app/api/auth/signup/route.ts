import { NextRequest } from "next/server";
import { signupFlow } from "../../../../lib/server/account-flows";
import { runFlow } from "../../../../lib/server/account-http";
import { requestDevice, setDeviceCookie } from "../../../../lib/server/device";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Creates an unconfirmed account and emails a confirmation link; confirming it
 * starts the free Pro trial. One account per device. Closed unless
 * PUBLIC_SIGNUP_ENABLED=true.
 */
export async function POST(request: NextRequest) {
  const device = requestDevice(request);
  const response = await runFlow(
    request,
    (body, ip) => signupFlow(body, ip, undefined, { deviceId: device.deviceId }),
    "Sign-up is temporarily unavailable. Please try again.",
  );
  setDeviceCookie(response, device.deviceId);
  return response;
}
