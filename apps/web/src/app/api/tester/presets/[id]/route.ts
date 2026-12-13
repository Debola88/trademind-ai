import { NextResponse, type NextRequest } from "next/server";
import { getEntitlements } from "@trademind/api/lib/entitlements";
import { getProPreset } from "@trademind/shared/strategy-dsl/pro-presets";
import { requireUser } from "../../../../../lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** A Pro-only preset with its rules: only Pro accounts (and staff) get them. */
export async function GET(request: NextRequest, context: Context) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const { id } = await context.params;
  const preset = getProPreset(id);
  if (!preset) return NextResponse.json({ error: "That preset was not found." }, { status: 404 });
  if (getEntitlements(auth.user).planId !== "pro") {
    return NextResponse.json({ error: `"${preset.name}" is part of the Pro plan. Upgrade to Pro to load it.`, code: "PRO_PRESET" }, { status: 403 });
  }
  return NextResponse.json({ preset }, { headers: { "Cache-Control": "private, no-store" } });
}
