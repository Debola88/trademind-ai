import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  closePaperTrade,
  createPaperTrade,
  listPaperTrades,
  updatePaperTradeJournal,
} from "@/lib/paper-trade-store";
import { marketSymbols } from "@/lib/market-data-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookieName = "trademind-paper-session";

function sessionSecret() {
  const secret =
    process.env.PAPER_SESSION_SECRET ?? process.env.MARKET_DATA_INGEST_SECRET;
  if (!secret) {
    throw new Error("PAPER_SESSION_SECRET must be configured on the server.");
  }
  return secret;
}

function signSession(id: string) {
  return createHmac("sha256", sessionSecret()).update(id).digest("hex");
}

function validSession(value: string | undefined) {
  if (!value) return null;
  const [id, signature, ...extra] = value.split(".");
  if (
    extra.length ||
    !id ||
    !signature ||
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) {
    return null;
  }
  const expected = signSession(id);
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))
    ? id
    : null;
}

function sessionFor(request: NextRequest) {
  const existing = validSession(request.cookies.get(cookieName)?.value);
  const id = existing ?? randomUUID();
  return {
    id,
    setCookie: existing === null,
    value: `${id}.${signSession(id)}`,
  };
}

function withSessionCookie(
  response: NextResponse,
  session: ReturnType<typeof sessionFor>,
) {
  if (session.setCookie) {
    response.cookies.set(cookieName, session.value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

function serializeTrade(trade: Awaited<ReturnType<typeof listPaperTrades>>[number]) {
  return {
    id: trade.id,
    pair: trade.symbol,
    side: trade.side,
    sizeLots: Number(trade.size_lots),
    entry: Number(trade.entry_price).toString(),
    current: Number(trade.current_price).toString(),
    stop: Number(trade.stop_price).toString(),
    target: Number(trade.target_price).toString(),
    pnl: Number(trade.pnl_usd),
    status: trade.status,
    openedAt: trade.opened_at.toISOString(),
    closedAt: trade.closed_at?.toISOString() ?? null,
    journal: trade.journal,
  };
}

export async function GET(request: NextRequest) {
  try {
    const session = sessionFor(request);
    const trades = await listPaperTrades(session.id);
    return withSessionCookie(
      NextResponse.json({ trades: trades.map(serializeTrade) }, {
        headers: { "Cache-Control": "private, no-store" },
      }),
      session,
    );
  } catch (error) {
    console.error("Unable to load paper trades.", error);
    return NextResponse.json(
      { error: "Paper-trade storage is unavailable. Check DATABASE_URL and apply database/migrations/002_paper_trades.sql." },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "A paper trade is required." }, { status: 400 });
    }
    const trade = body as Record<string, unknown>;
    const symbol = trade.symbol;
    const side = trade.side;
    const sizeLots = trade.sizeLots;
    const entry = trade.entry;
    const stop = trade.stop;
    const target = trade.target;
    if (
      typeof symbol !== "string" ||
      !marketSymbols.includes(symbol as (typeof marketSymbols)[number]) ||
      (side !== "Long" && side !== "Short") ||
      ![sizeLots, entry, stop, target].every(
        (value) => typeof value === "number" && Number.isFinite(value) && value > 0,
      ) ||
      (side === "Long" && !(Number(stop) < Number(entry) && Number(target) > Number(entry))) ||
      (side === "Short" && !(Number(stop) > Number(entry) && Number(target) < Number(entry)))
    ) {
      return NextResponse.json({ error: "Paper-trade fields or risk levels are invalid." }, { status: 400 });
    }

    const session = sessionFor(request);
    await createPaperTrade(session.id, {
      symbol,
      side,
      sizeLots: Number(sizeLots),
      entry: Number(entry),
      stop: Number(stop),
      target: Number(target),
    });
    const trades = await listPaperTrades(session.id);
    return withSessionCookie(
      NextResponse.json({ trades: trades.map(serializeTrade) }, { status: 201 }),
      session,
    );
  } catch (error) {
    console.error("Unable to create paper trade.", error);
    return NextResponse.json(
      { error: error instanceof Error && error.message.startsWith("No stored hourly")
        ? error.message
        : "Paper trade could not be saved. Check the database and paper-trade migration." },
      { status: 503 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body: unknown = await request.json();
    if (
      !body ||
      typeof body !== "object" ||
      !("id" in body) ||
      typeof body.id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(body.id) ||
      !("action" in body) ||
      (body.action !== "close" && body.action !== "journal")
    ) {
      return NextResponse.json({ error: "Invalid paper-trade update." }, { status: 400 });
    }
    const session = sessionFor(request);
    let updated: boolean;
    if (body.action === "close") {
      updated = await closePaperTrade(session.id, body.id);
    } else {
      if (!("journal" in body) || typeof body.journal !== "string" || body.journal.length > 4000) {
        return NextResponse.json({ error: "Journal notes must be 4,000 characters or fewer." }, { status: 400 });
      }
      updated = await updatePaperTradeJournal(session.id, body.id, body.journal);
    }
    if (!updated) {
      return NextResponse.json({ error: "Paper trade was not found or the requested update is no longer valid." }, { status: 404 });
    }
    const trades = await listPaperTrades(session.id);
    return withSessionCookie(
      NextResponse.json({ trades: trades.map(serializeTrade) }),
      session,
    );
  } catch (error) {
    console.error("Unable to update paper trade.", error);
    return NextResponse.json(
      { error: "Paper trade could not be updated. Check the database and paper-trade migration." },
      { status: 503 },
    );
  }
}
