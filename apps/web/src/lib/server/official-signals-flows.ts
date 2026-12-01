import type { MarketSymbol, MarketTimeframe } from "@trademind/api/lib/market-data-store";
import type { AiSignalRequest } from "@trademind/shared/ai-signal-analysis";
import { defaultMaxStopAtrByTimeframe } from "@trademind/shared/strategy/trend-pullback";
import type { MarketDataResponse, Signal } from "@trademind/shared/trademind-types";
import { buildOfficialSignal, type OfficialStrategyMode } from "@/lib/official-signals/build-signal";
import type { FlowResult } from "./account-flows";
import { loadMarketFeed } from "./market-feed";

// The official strategy's signals for the four FX pairs, built on the server
// from stored candles, so every visitor sees the same signals and the browser
// makes one request instead of sixteen.

const PAIRS: AiSignalRequest["pair"][] = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
/** Signals change only when a candle closes; a minute's reuse is plenty fresh. */
const CACHE_MS = 60_000;

type Kind = "hourly" | "fourHour" | "daily" | "monitoring";
const FEEDS: Array<{ kind: Kind; timeframe: MarketTimeframe; label: string; required: boolean }> = [
  { kind: "hourly", timeframe: "1h", label: "hourly candles", required: true },
  { kind: "fourHour", timeframe: "4h", label: "four-hour candles", required: false },
  { kind: "daily", timeframe: "1day", label: "daily candles", required: true },
  { kind: "monitoring", timeframe: "15min", label: "15-minute monitoring candles", required: false },
];

export type OfficialSignals = {
  signals: Signal[];
  /** What an AI review of each pair's signal is given, by pair. */
  requests: Record<string, AiSignalRequest>;
  /** Pairs or timeframes that could not be loaded, said plainly; null when all loaded. */
  error: string | null;
  serverTime: string;
};

export type OfficialSignalsDeps = {
  loadFeed: (symbol: MarketSymbol, timeframe: MarketTimeframe) => Promise<MarketDataResponse>;
  now: () => number;
};

const realDeps: OfficialSignalsDeps = { loadFeed: (symbol, timeframe) => loadMarketFeed(symbol, timeframe), now: () => Date.now() };

const cache = new Map<string, { at: number; value: OfficialSignals }>();

function stopLimit(value: string | null, fallback: number) {
  const number = Number(value);
  return value !== null && Number.isFinite(number) && number >= 0.1 && number <= 10 ? number : fallback;
}

/** GET ?strategy=trend-pullback|trend-trading&h1=&h4= (the stop limits in ATR, from the user's settings). */
export async function officialSignalsFlow(query: URLSearchParams, deps: OfficialSignalsDeps = realDeps): Promise<FlowResult> {
  const strategyMode: OfficialStrategyMode = query.get("strategy") === "trend-trading" ? "trend-trading" : "trend-pullback";
  const maxStopAtrByTimeframe = {
    H1: stopLimit(query.get("h1"), defaultMaxStopAtrByTimeframe.H1),
    H4: stopLimit(query.get("h4"), defaultMaxStopAtrByTimeframe.H4),
  };
  const key = `${strategyMode}|${maxStopAtrByTimeframe.H1}|${maxStopAtrByTimeframe.H4}`;
  const cached = cache.get(key);
  if (cached && deps.now() - cached.at < CACHE_MS) return { status: 200, body: cached.value };

  const errors: string[] = [];
  const loaded = await Promise.all(
    PAIRS.map(async (pair) => {
      const feeds: Partial<Record<Kind, MarketDataResponse>> = {};
      await Promise.all(
        FEEDS.map(async (feed) => {
          try {
            feeds[feed.kind] = await deps.loadFeed(pair as MarketSymbol, feed.timeframe);
          } catch {
            errors.push(`Unable to load ${pair} ${feed.label}.`);
          }
        }),
      );
      return { pair, feeds };
    }),
  );

  const nowMs = deps.now();
  const built = loaded
    .map(({ pair, feeds }) =>
      buildOfficialSignal({
        pair,
        strategyMode,
        maxStopAtrByTimeframe,
        candles: {
          hourly: feeds.hourly?.candles ?? [],
          fourHour: feeds.fourHour?.candles ?? [],
          daily: feeds.daily?.candles ?? [],
          monitoring: feeds.monitoring?.candles ?? [],
        },
        feeds,
        nowMs,
      }),
    )
    .filter((item) => item !== null);

  const nothingLoaded = loaded.every(({ feeds }) => !feeds.hourly && !feeds.daily);
  const value: OfficialSignals = {
    signals: built.map((item) => item.signal),
    requests: Object.fromEntries(built.map((item) => [item.signal.pair, item.request])),
    error:
      errors.length === 0
        ? null
        : nothingLoaded
          ? `No pair data loaded. ${errors.join(" ")}`
          : `Partial signal data: ${errors.join(" ")} Showing results only for pairs that loaded successfully.`,
    serverTime: new Date(nowMs).toISOString(),
  };
  // Only complete results are reused; a partial one is retried next time.
  if (errors.length === 0) cache.set(key, { at: nowMs, value });
  return { status: 200, body: value };
}

/** Clears the reuse cache (tests). */
export function clearOfficialSignalsCache() {
  cache.clear();
}
