import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  authCookieName,
  getAuthenticatedUser,
  unauthorizedResponse,
  type AuthUser,
} from "@trademind/api/lib/auth";

const maxRequestBodyBytes = 100 * 1024;

export async function requireUser(request: NextRequest): Promise<
  | { user: AuthUser; response?: never }
  | { user?: never; response: NextResponse }
> {
  try {
    const user = await getAuthenticatedUser(
      request.cookies.get(authCookieName)?.value,
    );
    return user
      ? { user }
      : { response: unauthorizedResponse() as NextResponse };
  } catch (error) {
    console.error("Unable to verify request session.", error);
    return {
      response: NextResponse.json(
        { error: "Authentication is temporarily unavailable." },
        { status: 503 },
      ),
    };
  }
}

/** The caller's address as reported by the hosting platform, for rate limiting. */
export function clientIp(request: Request) {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/** Like requireUser, but only for accounts with the admin role. */
export async function requireAdmin(request: NextRequest): Promise<
  | { user: AuthUser; response?: never }
  | { user?: never; response: NextResponse }
> {
  const auth = await requireUser(request);
  if (auth.response) return auth;
  return auth.user.role === "admin"
    ? auth
    : { response: NextResponse.json({ error: "This area is for administrators." }, { status: 403 }) };
}

export function hasValidBearerToken(request: Request) {
  const secret = process.env.MARKET_DATA_INGEST_SECRET;
  if (!secret) return false;

  const authorization = request.headers.get("authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  return (
    expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

export async function readJson(request: Request): Promise<
  | { body: unknown; response?: never }
  | { body?: never; response: NextResponse }
> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxRequestBodyBytes) {
    return {
      response: NextResponse.json(
        { error: "Request body exceeds the 100 KB limit." },
        { status: 413 },
      ),
    };
  }

  try {
    const reader = request.body?.getReader();
    if (!reader) {
      return {
        response: NextResponse.json(
          { error: "Request body must be valid JSON." },
          { status: 400 },
        ),
      };
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxRequestBodyBytes) {
        await reader.cancel();
        return {
          response: NextResponse.json(
            { error: "Request body exceeds the 100 KB limit." },
            { status: 413 },
          ),
        };
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { body: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return {
      response: NextResponse.json(
        { error: "Request body must be valid JSON." },
        { status: 400 },
      ),
    };
  }
}

export function clearCookie(response: NextResponse, name: string) {
  response.cookies.set(name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
}
