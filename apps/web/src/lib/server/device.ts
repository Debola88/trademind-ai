import { randomBytes } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

// The device cookie: a random id that lives for two years and is only ever
// read by the server. It is how sign-up recognises a device that already has
// an account (see @trademind/api/lib/signup-guard).

export const DEVICE_COOKIE = "corratrade-device";
const TWO_YEARS = 2 * 365 * 24 * 60 * 60;

/** The request's device id, or a new one when the browser has none (or a malformed one). */
export function requestDevice(request: NextRequest): { deviceId: string; isNew: boolean } {
  const current = request.cookies.get(DEVICE_COOKIE)?.value;
  if (current && /^[A-Za-z0-9_-]{43}$/.test(current)) return { deviceId: current, isNew: false };
  return { deviceId: randomBytes(32).toString("base64url"), isNew: true };
}

export function setDeviceCookie(response: NextResponse, deviceId: string) {
  response.cookies.set(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TWO_YEARS,
  });
}
