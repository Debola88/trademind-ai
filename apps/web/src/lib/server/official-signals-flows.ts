import { storedHistory, type MarketSymbol, type MarketTimeframe } from "@trademind/api/lib/market-data-store";
import { isEnabled } from "@trademind/shared/flags";
import { getInstrument, INSTRUMENTS, ORIGINAL_FX_PAIRS } from "@trademind/shared/instruments/registry";
import { isMarketOpen } from "@trademind/shared/instruments/trading-hours";
import type { AiSignalRequest } from "@trademind/shared/ai-signal-analysis";
import { defaultMaxStopAtrByTimeframe } from "@trademind/shared/strategy/trend-pullback";
import type { MarketDataResponse, Signal } from "@trademind/shared/trademind-types";
import { buildOfficialSignal, type OfficialStrategyMode } from "@/lib/official-signals/build-signal";
import type { FlowResult } from "./account-flows";
import { loadMarketFeeds } from "./market-feed";

// The official strategy's signals for every market with stored prices, built
// on the server from stored candles, so every visitor sees the same signals
// and the browser makes one request.

/** Signals change only when a candle closes; a minute's reuse is plenty fresh. */
const CACHE_MS = 60_000;

type Kind = "hourly" | "fourHour" | "daily" | "monitoring";
// Only what the strategies use: 200+ daily candles for the 200-day EMA (with
// room for it to settle), 60+ entry candles (the AI review reads the last
// 100), and a few hours of 15-minute candles to watch the entry window.
const FEEDS: Array<{ kind: Kind; timeframe: MarketTimeframe; label: string; required: boolean; limit: number }> = [
  { kind: "hourly", timeframe: "1h", label: "hourly candles", required: true, limit: 200 },
  { kind: "fourHour", timeframe: "4h", label: "four-hour candles", required: false, limit: 200 },
  { kind: "daily", timeframe: "1day", label: "daily candles", required: true, limit: 300 },
  { kind: "monitoring", timeframe: "15min", label: "15-minute monitoring candles", required: false, limit: 64 },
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
  /** One timeframe's candles for every market, in one database query; markets without candles are left out. */
  loadFeeds: (symbols: MarketSymbol[], timeframe: MarketTimeframe, limit: number) => Promise<Map<string, MarketDataResponse>>;
  now: () => number;
  /** The markets to build signals for; the original four FX pairs when left out. */
  markets?: () => Promise<string[]>;
};

/** Every market with stored history: FX always, the rest when CFDs are switched on. */
async function marketsWithData() {
  const offered = INSTRUMENTS.filter((instrument) => instrument.assetClass === "fx" || isEnabled("cfd")).map((instrument) => instrument.symbol);
  const history = await storedHistory(offered);
  return offered.filter((symbol) => history.has(symbol));
}

const realDeps: OfficialSignalsDeps = { loadFeeds: loadMarketFeeds, now: () => Date.now(), markets: marketsWithData };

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
  const markets = deps.markets ? await deps.markets() : [...ORIGINAL_FX_PAIRS];
  // One query per timeframe, run one after another: the pool has one connection.
  const byTimeframe: Partial<Record<Kind, Map<string, MarketDataResponse>>> = {};
  for (const feed of FEEDS) {
    try {
      byTimeframe[feed.kind] = await deps.loadFeeds(markets, feed.timeframe, feed.limit);
    } catch {
      errors.push(`Unable to load ${feed.label}.`);
    }
  }
  const loaded = markets.map((pair) => {
    const feeds: Partial<Record<Kind, MarketDataResponse>> = {};
    for (const feed of FEEDS) {
      const found = byTimeframe[feed.kind]?.get(pair);
      if (found) feeds[feed.kind] = found;
      // A market without 15-minute or 4-hour candles (crypto, stocks) is normal.
      else if (feed.required && byTimeframe[feed.kind]) errors.push(`No ${pair} ${feed.label} are stored.`);
    }
    return { pair, feeds };
  });

  const nowMs = deps.now();
  const built = loaded
    .map(({ pair, feeds }) => {
      const instrument = getInstrument(pair);
      return buildOfficialSignal({
        pair,
        marketOpen: instrument ? isMarketOpen(instrument, new Date(nowMs)) : true,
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
      });
    })
    .filter((item) => item !== null);

  const nothingLoaded = loaded.every(({ feeds }) => !feeds.hourly && !feeds.daily);
  const value: OfficialSignals = {
    signals: built.map((item) => item.signal),
    requests: Object.fromEntries(built.map((item) => [item.signal.pair, item.request])),
    error:
      errors.length === 0
        ? null
        : nothingLoaded
          ? `No market data loaded. ${errors.join(" ")}`
          : `Partial signal data: ${errors.join(" ")} Showing results only for markets that loaded successfully.`,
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
