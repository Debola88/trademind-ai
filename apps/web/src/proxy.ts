import { NextRequest, NextResponse } from "next/server";
import { authCookieName } from "@trademind/shared/auth-constants";

// Pages reachable without signing in.
const publicPages = new Set([
  "/login",
  "/signup",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/terms",
  "/privacy",
  "/pricing",
  // Whether the service is working, for anyone, signed in or not.
  "/status",
  // Reached from email footers, often on a device that is not signed in.
  "/unsubscribe",
  // Search-engine files must be readable without signing in.
  "/robots.txt",
  "/sitemap.xml",
]);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }
  // A verified report shared by link: anyone with the link can read it.
  if (publicPages.has(pathname) || pathname.startsWith("/r/")) {
    return NextResponse.next();
  }
  // The landing page is for visitors; people with a session go straight to the app.
  if (pathname === "/") {
    return request.cookies.has(authCookieName)
      ? NextResponse.redirect(new URL("/overview", request.url))
      : NextResponse.next();
  }
  if (!request.cookies.has(authCookieName)) {
    return NextResponse.redirect(
      new URL(`/login?next=${encodeURIComponent(pathname + search)}`, request.url),
    );
  }
  return NextResponse.next();
}

export const config = {
  // Static files every visitor needs, signed in or not (the tab icon included).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml).*)"],
};
