import { Router } from "express";
import {
  getCandles,
  ingestProviderCandles,
  marketSymbols,
  marketTimeframes,
  type MarketSymbol,
  type MarketTimeframe,
} from "../lib/market-data-store";
import { hasValidBearerToken, requireUser, sendError } from "../lib/http";

export const marketRouter = Router();

const timeframeMap: Record<string, MarketTimeframe> = {
  "15m": "15min",
  "15min": "15min",
  "1H": "1h",
  "1h": "1h",
  "4H": "4h",
  "4h": "4h",
  "1D": "1day",
  "1d": "1day",
  "1day": "1day",
};
const candlesPerDay: Record<MarketTimeframe, number> = {
  "15min": 96,
  "1h": 24,
  "4h": 6,
  "1day": 1,
};
const refreshCountRange = { min: 1, max: 500 } as const;
const backfillCountRange = { min: 2_000, max: 20_000 } as const;

marketRouter.get("/", requireUser, async (request, response) => {
  const symbol = request.query.symbol ?? "EUR/USD";
  const requestedTimeframe = request.query.timeframe ?? "1H";
  const timeframe = timeframeMap[String(requestedTimeframe)];
  const daysValue = request.query.days;
  const days = daysValue === undefined ? undefined : Number(daysValue);

  if (
    typeof symbol !== "string" ||
    !marketSymbols.includes(symbol as MarketSymbol)
  ) {
    sendError(response, 400, "Unsupported currency pair.");
    return;
  }
  if (!timeframe || !marketTimeframes.includes(timeframe)) {
    sendError(response, 400, "Unsupported timeframe.");
    return;
  }
  if (
    daysValue !== undefined &&
    (!Number.isInteger(days) || (days ?? 0) < 1 || (days ?? 0) > 3650)
  ) {
    sendError(response, 400, "Historical range must be an integer between 1 and 3650 days.");
    return;
  }

  const limit = days
    ? Math.min(days * candlesPerDay[timeframe] + 100, 20_000)
    : 500;
  try {
    const stored = await getCandles({
      symbol: symbol as MarketSymbol,
      timeframe,
      days,
      limit,
    });
    if (stored.candles.length === 0) {
      sendError(
        response,
        503,
        `No ${symbol} ${timeframe} candles are stored yet. Run the protected market-data ingestion endpoint first.`,
      );
      return;
    }
    const latestCandle = stored.candles.at(-1)!;
    response.setHeader("Cache-Control", "private, no-store");
    response.json({
      symbol,
      interval: timeframe,
      source: `${stored.source ?? "Unknown provider"} · PostgreSQL`,
      updatedAt: stored.updatedAt,
      latestCandleAt: latestCandle.time,
      current: latestCandle.close,
      candles: stored.candles,
    });
  } catch (error) {
    console.error("Unable to read stored market candles.", error);
    sendError(
      response,
      503,
      error instanceof Error &&
        error.message === "DATABASE_URL is not configured on the server."
        ? error.message
        : "PostgreSQL market data is unavailable. Check DATABASE_URL and apply packages/database/migrations/001_market_candles.sql.",
    );
  }
});

marketRouter.post("/ingest", async (request, response) => {
  if (!process.env.MARKET_DATA_INGEST_SECRET) {
    sendError(response, 503, "MARKET_DATA_INGEST_SECRET is not configured on the server.");
    return;
  }
  if (!hasValidBearerToken(request)) {
    sendError(response, 401, "A valid ingestion bearer token is required.");
    return;
  }
  if (!process.env.TIINGO_API_KEY) {
    sendError(response, 503, "TIINGO_API_KEY is not configured on the server.");
    return;
  }

  const input: unknown = request.body;
  if (!input || typeof input !== "object") {
    sendError(response, 400, "Request body must be a JSON object.");
    return;
  }
  const body = input as Record<string, unknown>;
  const symbol = body.symbol;
  const timeframe = body.timeframe;
  const mode = body.mode ?? "refresh";
  const count = body.count ?? (mode === "backfill" ? 5_000 : 10);
  if (
    typeof symbol !== "string" ||
    !marketSymbols.includes(symbol as MarketSymbol)
  ) {
    sendError(response, 400, "Choose a supported currency pair.");
    return;
  }
  if (
    typeof timeframe !== "string" ||
    !marketTimeframes.includes(timeframe as MarketTimeframe)
  ) {
    sendError(response, 400, "Choose a supported timeframe.");
    return;
  }
  if (mode !== "refresh" && mode !== "backfill") {
    sendError(response, 400, "mode must be either refresh or backfill.");
    return;
  }
  const range = mode === "backfill" ? backfillCountRange : refreshCountRange;
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < range.min ||
    count > range.max
  ) {
    sendError(
      response,
      400,
      `count must be an integer between ${range.min} and ${range.max} candles for ${mode} mode.`,
    );
    return;
  }
  try {
    response.json(
      await ingestProviderCandles({
        symbol: symbol as MarketSymbol,
        timeframe: timeframe as MarketTimeframe,
        count,
      }),
    );
  } catch (error) {
    console.error("Market candle ingestion failed.", error);
    sendError(
      response,
      502,
      error instanceof Error
        ? error.message
        : "An unexpected market data ingestion error occurred.",
    );
  }
});
