import { NextResponse, type NextRequest } from "next/server";
import { exportAccountData } from "@trademind/api/lib/account-export";
import { requireUser } from "../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the app holds about the signed-in account, as a JSON download. */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const data = await exportAccountData(auth.user.id);
    if (!data) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="corratrade-data-${new Date().toISOString().slice(0, 10)}.json"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Data export failed.", error);
    return NextResponse.json({ error: "Your data could not be exported right now." }, { status: 503 });
  }
}
