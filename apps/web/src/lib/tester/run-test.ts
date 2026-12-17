import { buildReport, type StrategyReport } from "@trademind/shared/backtest/report";
import {
  runWalkForward,
  type StrategyWalkForwardResult,
  type WalkForwardCosts,
  type WalkForwardTune,
} from "@trademind/shared/backtest/walk-forward";
import type { DslCandle } from "@trademind/shared/strategy-dsl/interpreter";
import { assertValidStrategy, marketsUsed } from "@trademind/shared/strategy-dsl/schema";
import {
  getInstrument,
  isInstrumentSymbol,
  usdConversionSymbol,
  type Instrument,
} from "@trademind/shared/instruments/registry";

/** The original FX defaults; each instrument now carries its own (see costsFor). */
export const DEFAULT_COSTS: WalkForwardCosts = {
  spreadPips: 0.4,
  slippagePips: 0.2,
  commissionPerLotPerSideUsd: 3.5,
};

/** An instrument's typical costs, in the units the engine expects. */
export function costsFor(instrument: Instrument): WalkForwardCosts {
  return {
    spreadPips: instrument.defaultCosts.spreadPoints,
    slippagePips: instrument.defaultCosts.slippagePoints,
    commissionPerLotPerSideUsd: instrument.defaultCosts.commissionPerLotPerSide,
  };
}

/** The typical costs with the user's own measured slippage put in, when there is one. */
export function ownSlippage(costs: WalkForwardCosts, measured: number | undefined): WalkForwardCosts {
  return typeof measured === "number" && Number.isFinite(measured) && measured >= 0 ? { ...costs, slippagePips: measured } : costs;
}

/** Costs raised (or kept) by a factor between 1 and 3. */
export function scaledCosts(costs: WalkForwardCosts, multiplier = 1): WalkForwardCosts {
  const factor = Number.isFinite(multiplier) ? Math.min(3, Math.max(1, multiplier)) : 1;
  return {
    spreadPips: costs.spreadPips * factor,
    slippagePips: costs.slippagePips * factor,
    commissionPerLotPerSideUsd: costs.commissionPerLotPerSideUsd * factor,
  };
}

/**
 * Exchange rate at any moment from a pair's daily closes: the last close at or
 * before that moment (the first close before the data starts).
 */
export function ratesFromDailyCloses(symbol: string, candles: DslCandle[]) {
  const times = candles.map((candle) => Date.parse(candle.time));
  return (timeMs: number) => {
    if (candles.length === 0) return undefined;
    let low = 0;
    let high = candles.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (times[mid] <= timeMs) low = mid;
      else high = mid - 1;
    }
    return { [symbol]: candles[low].close };
  };
}

export type TestRequest = {
  definition: unknown;
  /** Instrument symbols (the name predates CFDs). */
  pairs: string[];
  testDays?: number;
  tune?: WalkForwardTune | null;
  /** Overrides every instrument's own typical costs. */
  costs?: WalkForwardCosts;
  /** Multiplies each instrument's own costs (the overfit check uses 1.5). Ignored when `costs` is set. */
  costMultiplier?: number;
  /** Slippage the user's own broker fills showed, per market: replaces the typical figure. Ignored when `costs` is set. */
  slippageBySymbol?: Record<string, number>;
  /** Overnight financing; on by default, as a real account would charge it. */
  chargeFinancing?: boolean;
};

export type TestProgress = {
  stage: "loading" | "testing" | "reporting";
  pair?: string;
  /** Pairs finished so far. */
  done: number;
  total: number;
};

export type TestTimeframe = "M15" | "H1" | "H4" | "D1";

/** Supplies candles for one pair and timeframe (the worker fetches them). */
export type CandleLoader = (symbol: string, timeframe: TestTimeframe) => Promise<DslCandle[]>;

export type TestOutcome = {
  report: StrategyReport;
  results: StrategyWalkForwardResult[];
  /** Things the person should know about how the test was run (for example a data gap). */
  notes?: string[];
};

const DAY_MS = 86_400_000;
/** A signal market whose prices end this long before the traded market's would otherwise be read as frozen. */
const SIGNAL_GAP_MS = 3 * DAY_MS;

/**
 * Cuts the traded market's candles where another market's data stops, when it stops well before the traded
 * market's: past that point the other market's last price would be reused as if it were still moving.
 */
export function trimToSignalData(
  entry: DslCandle[],
  daily: DslCandle[],
  signalDaily: Record<string, DslCandle[]>,
): { entry: DslCandle[]; daily: DslCandle[]; notes: string[] } {
  const lastOf = (candles: DslCandle[]) => (candles.length ? Date.parse(candles[candles.length - 1].time) : 0);
  const tradedEnd = lastOf(daily);
  let cut = Number.POSITIVE_INFINITY;
  const notes: string[] = [];
  for (const [market, candles] of Object.entries(signalDaily)) {
    const end = lastOf(candles);
    if (tradedEnd - end > SIGNAL_GAP_MS) {
      cut = Math.min(cut, end + DAY_MS);
      notes.push(`${market} prices stop on ${new Date(end).toISOString().slice(0, 10)}, so this test ends there instead of running to ${new Date(tradedEnd).toISOString().slice(0, 10)}.`);
    }
  }
  if (!Number.isFinite(cut)) return { entry, daily, notes };
  return { entry: entry.filter((c) => Date.parse(c.time) < cut), daily: daily.filter((c) => Date.parse(c.time) < cut), notes };
}

export class TestCancelledError extends Error {
  constructor() {
    super("The test was cancelled.");
    this.name = "AbortError";
  }
}

/** Lets pending messages (and the progress bar) through between heavy steps. */
const yieldToEventLoop = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Runs a walk-forward test of a strategy definition across several pairs and
 * returns the report. Pure orchestration: candles come from `loadCandles`, so
 * the same code runs in the browser worker and in Node tests.
 */
export async function runStrategyTest({
  request,
  loadCandles,
  onProgress,
  signal,
}: {
  request: TestRequest;
  loadCandles: CandleLoader;
  onProgress?: (progress: TestProgress) => void;
  signal?: AbortSignal;
}): Promise<TestOutcome> {
  const definition = assertValidStrategy(request.definition, { crossMarket: true });
  const signalMarkets = marketsUsed(definition);
  const pairs = request.pairs;
  if (pairs.length === 0 || new Set(pairs).size !== pairs.length) {
    throw new Error("Choose at least one pair, each only once.");
  }
  // Tradable markets only: the signal-only bond markets can be read by rules but never tested as a pair.
  const unsupported = pairs.filter((pair) => !isInstrumentSymbol(pair));
  if (unsupported.length > 0) throw new Error(`Unsupported market: ${unsupported.join(", ")}.`);
  const testDays = request.testDays ?? 60;
  if (!Number.isFinite(testDays) || testDays < 7 || testDays > 365) {
    throw new Error("Test windows must be between 7 and 365 days.");
  }

  const results: StrategyWalkForwardResult[] = [];
  const notes = new Set<string>();
  for (let index = 0; index < pairs.length; index += 1) {
    const symbol = pairs[index];
    if (signal?.aborted) throw new TestCancelledError();
    onProgress?.({ stage: "loading", pair: symbol, done: index, total: pairs.length });
    const instrument = getInstrument(symbol)!;
    const conversionSymbol = usdConversionSymbol(instrument);
    const [loadedEntry, loadedDaily, conversionCandles] = await Promise.all([
      loadCandles(symbol, definition.entryTimeframe),
      loadCandles(symbol, "D1"),
      conversionSymbol ? loadCandles(conversionSymbol, "D1") : Promise.resolve([]),
    ]);
    if (signal?.aborted) throw new TestCancelledError();
    // Candles of the other markets the rules read (a bond yield, gold, ...).
    const marketCandles: Record<string, { entry: DslCandle[]; daily: DslCandle[] }> = {};
    for (const { market, needsEntry } of signalMarkets) {
      const [entry, daily] = await Promise.all([
        needsEntry ? loadCandles(market, definition.entryTimeframe) : Promise.resolve([] as DslCandle[]),
        loadCandles(market, "D1"),
      ]);
      if (daily.length === 0 || (needsEntry && entry.length === 0)) {
        throw new Error(`No price history is stored for ${market} yet, so a rule that reads it cannot be tested. Try again once its data has loaded.`);
      }
      marketCandles[market] = { entry, daily };
    }
    if (signal?.aborted) throw new TestCancelledError();
    // Where another market's data ends well before this one's, stop the test there rather than reuse its last price.
    const trimmed = trimToSignalData(loadedEntry, loadedDaily, Object.fromEntries(Object.entries(marketCandles).map(([market, value]) => [market, value.daily])));
    trimmed.notes.forEach((note) => notes.add(note));
    const entryCandles = trimmed.entry;
    const dailyCandles = trimmed.daily;
    if (entryCandles.length === 0 || dailyCandles.length === 0) {
      throw new Error(`No price history is stored for ${symbol} yet, so it cannot be tested. Choose another market or try again once its data has loaded.`);
    }

    onProgress?.({ stage: "testing", pair: symbol, done: index, total: pairs.length });
    await yieldToEventLoop();
    results.push(
      runWalkForward({
        definition,
        symbol,
        entryCandles,
        dailyCandles,
        marketCandles,
        costs: request.costs ?? scaledCosts(ownSlippage(costsFor(instrument), request.slippageBySymbol?.[symbol]), request.costMultiplier),
        testDays,
        tune: request.tune ?? null,
        chargeFinancing: request.chargeFinancing ?? true,
        conversionRatesAt: conversionSymbol ? ratesFromDailyCloses(conversionSymbol, conversionCandles) : undefined,
      }),
    );
  }

  if (signal?.aborted) throw new TestCancelledError();
  onProgress?.({ stage: "reporting", done: pairs.length, total: pairs.length });
  return { report: buildReport(results), results, ...(notes.size > 0 ? { notes: [...notes] } : {}) };
}
