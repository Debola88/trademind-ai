import { NextRequest, NextResponse } from "next/server";
import {
  closePaperTrade,
  createPaperTrade,
  listPaperTrades,
  updatePaperTradeJournal,
} from "@trademind/api/lib/paper-trade-store";
import { calculatePaperTradeRiskUsd } from "@trademind/shared/paper-trade-math";
import { requireUser, readJson } from "../../../lib/server/http";
import { availableInstrument } from "../../../lib/server/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function paperRiskPolicy() {
  const readSetting = (name: string, fallback: number) => {
    const raw = process.env[name];
    const value = raw === undefined ? fallback : Number(raw);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`${name} must be a positive number.`);
    }
    return value;
  };
  const accountBalanceUsd = readSetting("PAPER_ACCOUNT_BALANCE_USD", 10_000);
  const maxRiskPercent = readSetting("PAPER_MAX_RISK_PERCENT", 1);
  if (maxRiskPercent > 100) {
    throw new Error("PAPER_MAX_RISK_PERCENT must not exceed 100.");
  }
  return {
    accountBalanceUsd,
    maxRiskPercent,
    maxRiskUsd: (accountBalanceUsd * maxRiskPercent) / 100,
  };
}

function serializeTrade(
  trade: Awaited<ReturnType<typeof listPaperTrades>>[number],
) {
  return {
    id: trade.id,
    pair: trade.symbol,
    side: trade.side,
    sizeLots: Number(trade.size_lots),
    entry: Number(trade.entry_price).toString(),
    current: Number(trade.current_price).toString(),
    stop: Number(trade.stop_price).toString(),
    // Strategy trades may have no fixed target; "" keeps the field a string for older clients.
    target: trade.target_price === null ? "" : Number(trade.target_price).toString(),
    pnl: Number(trade.pnl_usd),
    status: trade.status,
    openedAt: trade.opened_at.toISOString(),
    closedAt: trade.closed_at?.toISOString() ?? null,
    journal: trade.journal,
  };
}

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  try {
    const [trades, riskPolicy] = await Promise.all([
      listPaperTrades(auth.user.id),
      Promise.resolve(paperRiskPolicy()),
    ]);
    return NextResponse.json(
      { trades: trades.map(serializeTrade), riskPolicy },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Unable to load paper trades.", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error && error.message.startsWith("PAPER_")
            ? error.message
            : "Paper trades are temporarily unavailable. Try again in a moment.",
      },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  if (!parsed.body || typeof parsed.body !== "object") {
    return NextResponse.json(
      { error: "A paper trade is required." },
      { status: 400 },
    );
  }

  const trade = parsed.body as Record<string, unknown>;
  const { symbol, side, sizeLots, entry, stop, target } = trade;
  if (
    typeof symbol !== "string" ||
    !availableInstrument(symbol) ||
    (side !== "Long" && side !== "Short") ||
    ![sizeLots, entry, stop, target].every(
      (value) =>
        typeof value === "number" && Number.isFinite(value) && value > 0,
    ) ||
    (side === "Long" &&
      !(Number(stop) < Number(entry) && Number(target) > Number(entry))) ||
    (side === "Short" &&
      !(Number(stop) > Number(entry) && Number(target) < Number(entry)))
  ) {
    return NextResponse.json(
      { error: "Paper-trade fields or risk levels are invalid." },
      { status: 400 },
    );
  }

  try {
    const riskPolicy = paperRiskPolicy();
    const riskUsd = calculatePaperTradeRiskUsd({
      symbol,
      sizeLots: Number(sizeLots),
      entry: Number(entry),
      stop: Number(stop),
    });
    if (riskUsd > riskPolicy.maxRiskUsd + 1e-8) {
      return NextResponse.json(
        {
          error: `Estimated loss at the stop is $${riskUsd.toFixed(2)}, above the configured paper-trade limit of $${riskPolicy.maxRiskUsd.toFixed(2)} (${riskPolicy.maxRiskPercent}% of $${riskPolicy.accountBalanceUsd.toFixed(2)}). Reduce the lot size or tighten the stop.`,
        },
        { status: 400 },
      );
    }
    await createPaperTrade(auth.user.id, {
      symbol,
      side,
      sizeLots: Number(sizeLots),
      entry: Number(entry),
      stop: Number(stop),
      target: Number(target),
    });
    const trades = await listPaperTrades(auth.user.id);
    return NextResponse.json(
      { trades: trades.map(serializeTrade), riskPolicy },
      { status: 201 },
    );
  } catch (error) {
    console.error("Unable to create paper trade.", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error && error.message.startsWith("PAPER_")
            ? error.message
            : error instanceof Error &&
                error.message.startsWith("No stored hourly")
              ? error.message
              : "Paper trade could not be saved. Check the database and paper-trade migration.",
      },
      { status: 503 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireUser(request);
  if (auth.response) return auth.response;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.body;
  if (
    !body ||
    typeof body !== "object" ||
    !("id" in body) ||
    typeof body.id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(body.id) ||
    !("action" in body) ||
    (body.action !== "close" && body.action !== "journal")
  ) {
    return NextResponse.json(
      { error: "Invalid paper-trade update." },
      { status: 400 },
    );
  }

  try {
    let updated: boolean;
    if (body.action === "close") {
      updated = await closePaperTrade(auth.user.id, body.id);
    } else {
      if (
        !("journal" in body) ||
        typeof body.journal !== "string" ||
        body.journal.length > 4000
      ) {
        return NextResponse.json(
          { error: "Journal notes must be 4,000 characters or fewer." },
          { status: 400 },
        );
      }
      updated = await updatePaperTradeJournal(
        auth.user.id,
        body.id,
        body.journal,
      );
    }
    if (!updated) {
      return NextResponse.json(
        {
          error:
            "Paper trade was not found or the requested update is no longer valid.",
        },
        { status: 404 },
      );
    }
    const trades = await listPaperTrades(auth.user.id);
    return NextResponse.json({ trades: trades.map(serializeTrade) });
  } catch (error) {
    console.error("Unable to update paper trade.", error);
    return NextResponse.json(
      {
        error:
          "Paper trade could not be updated. Check the database and paper-trade migration.",
      },
      { status: 503 },
    );
  }
}
