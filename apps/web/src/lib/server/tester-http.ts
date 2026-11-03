import { NextResponse } from "next/server";
import { TesterError } from "@trademind/api/lib/tester-store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids go straight into SQL as uuids, so reject anything else before the database does. */
export function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** Turns a store error into a response; anything unexpected becomes a generic 503. */
export function testerErrorResponse(error: unknown, fallback: string) {
  if (error instanceof TesterError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 503 });
}

export function badId() {
  return NextResponse.json({ error: "That id is not valid." }, { status: 400 });
}
