import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import {
  authCookieName,
  getAuthenticatedUser,
  type AuthUser,
} from "./auth";

export function sendError(
  response: Response,
  status: number,
  error: string,
) {
  return response.status(status).json({ error });
}

export function readCookie(request: Request, name: string) {
  const cookies = request.headers.cookie?.split(";") ?? [];
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue;
    const value = cookie.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

export function setAuthCookie(
  response: Response,
  token: string,
  maxAgeSeconds: number,
) {
  response.cookie(authCookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds * 1000,
  });
}

export function clearCookie(response: Response, name: string) {
  response.clearCookie(name, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export async function requireUser(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const user = await getAuthenticatedUser(
      readCookie(request, authCookieName),
    );
    if (!user) {
      sendError(response, 401, "Sign in is required.");
      return;
    }
    response.locals.authUser = user satisfies AuthUser;
    next();
  } catch (error) {
    console.error("Unable to verify request session.", error);
    sendError(response, 503, "Authentication is temporarily unavailable.");
  }
}

export function hasValidBearerToken(request: Request) {
  const secret = process.env.MARKET_DATA_INGEST_SECRET;
  if (!secret) return false;

  const authorization = request.header("authorization") ?? "";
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
