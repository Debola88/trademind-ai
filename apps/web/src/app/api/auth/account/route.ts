import { NextRequest, NextResponse } from "next/server";
import { deleteAccount, LastOwnerError } from "@trademind/api/lib/account-store";
import { authCookieName, revokeAuthSession } from "@trademind/api/lib/auth";
import { clearCookie, requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;

  try {
    const deleted = await deleteAccount(auth.user.id);
    if (!deleted) {
      return NextResponse.json(
        { error: "The account could not be deleted." },
        { status: 404 },
      );
    }
    await revokeAuthSession(request.cookies.get(authCookieName)?.value);
    const response = NextResponse.json({
      success: true,
      message: "Your account and account-owned data were deleted.",
    });
    clearCookie(response, authCookieName);
    return response;
  } catch (error) {
    if (error instanceof LastOwnerError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("Unable to delete account.", error);
    return NextResponse.json(
      { error: "Account deletion is temporarily unavailable. Please try again." },
      { status: 503 },
    );
  }
}
