import { NextRequest, NextResponse } from "next/server";
import { authCookieName } from "@trademind/shared/auth-constants";

// Pages reachable without signing in.
const publicPages = new Set(["/login", "/signup", "/verify-email", "/forgot-password", "/reset-password"]);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }
  if (publicPages.has(pathname)) {
    return NextResponse.next();
  }
  if (!request.cookies.has(authCookieName)) {
    return NextResponse.redirect(
      new URL(`/login?next=${encodeURIComponent(pathname + search)}`, request.url),
    );
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
