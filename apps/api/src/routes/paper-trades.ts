import { Router } from "express";
import {
  closePaperTrade,
  createPaperTrade,
  listPaperTrades,
  syncForwardTestTrades,
  updatePaperTradeJournal,
} from "../lib/paper-trade-store";
import { marketSymbols } from "../lib/market-data-store";
import { calculatePaperTradeRiskUsd } from "@trademind/shared/paper-trade-math";
import { hasValidBearerToken, requireUser, sendError } from "../lib/http";

export const paperTradesRouter = Router();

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
    target: Number(trade.target_price).toString(),
    pnl: Number(trade.pnl_usd),
    status: trade.status,
    openedAt: trade.opened_at.toISOString(),
    closedAt: trade.closed_at?.toISOString() ?? null,
    journal: trade.journal,
  };
}

paperTradesRouter.get("/", requireUser, async (_request, response) => {
  const user = response.locals.authUser;
  try {
    const [trades, riskPolicy] = await Promise.all([
      listPaperTrades(user.id),
      Promise.resolve(paperRiskPolicy()),
    ]);
    response.setHeader("Cache-Control", "private, no-store");
    response.json({ trades: trades.map(serializeTrade), riskPolicy });
  } catch (error) {
    console.error("Unable to load paper trades.", error);
    sendError(
      response,
      503,
      error instanceof Error && error.message.startsWith("PAPER_")
        ? error.message
        : "Paper-trade storage is unavailable. Check DATABASE_URL and apply packages/database/migrations/002_paper_trades.sql.",
    );
  }
});

paperTradesRouter.post("/", requireUser, async (request, response) => {
  const user = response.locals.authUser;
  const input: unknown = request.body;
  if (!input || typeof input !== "object") {
    sendError(response, 400, "A paper trade is required.");
    return;
  }
  const trade = input as Record<string, unknown>;
  const { symbol, side, sizeLots, entry, stop, target } = trade;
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
    sendError(response, 400, "Paper-trade fields or risk levels are invalid.");
    return;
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
      sendError(
        response,
        400,
        `Estimated loss at the stop is $${riskUsd.toFixed(2)}, above the configured paper-trade limit of $${riskPolicy.maxRiskUsd.toFixed(2)} (${riskPolicy.maxRiskPercent}% of $${riskPolicy.accountBalanceUsd.toFixed(2)}). Reduce the lot size or tighten the stop.`,
      );
      return;
    }
    await createPaperTrade(user.id, {
      symbol,
      side,
      sizeLots: Number(sizeLots),
      entry: Number(entry),
      stop: Number(stop),
      target: Number(target),
    });
    const trades = await listPaperTrades(user.id);
    response.status(201).json({ trades: trades.map(serializeTrade), riskPolicy });
  } catch (error) {
    console.error("Unable to create paper trade.", error);
    sendError(
      response,
      503,
      error instanceof Error && error.message.startsWith("PAPER_")
        ? error.message
        : error instanceof Error && error.message.startsWith("No stored hourly")
          ? error.message
          : "Paper trade could not be saved. Check the database and paper-trade migration.",
    );
  }
});

paperTradesRouter.patch("/", requireUser, async (request, response) => {
  const user = response.locals.authUser;
  const body: unknown = request.body;
  if (
    !body ||
    typeof body !== "object" ||
    !("id" in body) ||
    typeof body.id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(body.id) ||
    !("action" in body) ||
    (body.action !== "close" && body.action !== "journal")
  ) {
    sendError(response, 400, "Invalid paper-trade update.");
    return;
  }
  try {
    let updated: boolean;
    if (body.action === "close") {
      updated = await closePaperTrade(user.id, body.id);
    } else {
      if (
        !("journal" in body) ||
        typeof body.journal !== "string" ||
        body.journal.length > 4000
      ) {
        sendError(response, 400, "Journal notes must be 4,000 characters or fewer.");
        return;
      }
      updated = await updatePaperTradeJournal(user.id, body.id, body.journal);
    }
    if (!updated) {
      sendError(response, 404, "Paper trade was not found or the requested update is no longer valid.");
      return;
    }
    const trades = await listPaperTrades(user.id);
    response.json({ trades: trades.map(serializeTrade) });
  } catch (error) {
    console.error("Unable to update paper trade.", error);
    sendError(response, 503, "Paper trade could not be updated. Check the database and paper-trade migration.");
  }
});

paperTradesRouter.post("/auto", async (request, response) => {
  if (!process.env.MARKET_DATA_INGEST_SECRET) {
    sendError(response, 503, "MARKET_DATA_INGEST_SECRET is not configured on the server.");
    return;
  }
  if (!hasValidBearerToken(request)) {
    sendError(response, 401, "A valid ingestion bearer token is required.");
    return;
  }
  try {
    const result = await syncForwardTestTrades();
    response.json({
      success: true,
      message: `Forward test synchronized: ${result.settledTrades} trade(s) settled, ${result.newTrades} new trade(s) opened.`,
      ...result,
    });
  } catch (error) {
    console.error("Automated forward test synchronization failed:", error);
    sendError(
      response,
      500,
      error instanceof Error
        ? error.message
        : "An unexpected error occurred during forward test synchronization.",
    );
  }
});
