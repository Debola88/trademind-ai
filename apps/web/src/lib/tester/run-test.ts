import { buildReport, type StrategyReport } from "@trademind/shared/backtest/report";
import {
  runWalkForward,
  type StrategyWalkForwardResult,
  type WalkForwardCosts,
  type WalkForwardTune,
} from "@trademind/shared/backtest/walk-forward";
import type { DslCandle } from "@trademind/shared/strategy-dsl/interpreter";
import { assertValidStrategy, PAIRS } from "@trademind/shared/strategy-dsl/schema";

export const DEFAULT_COSTS: WalkForwardCosts = {
  spreadPips: 0.4,
  slippagePips: 0.2,
  commissionPerLotPerSideUsd: 3.5,
};

export type TestRequest = {
  definition: unknown;
  pairs: string[];
  testDays?: number;
  tune?: WalkForwardTune | null;
  costs?: WalkForwardCosts;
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
};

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
  const definition = assertValidStrategy(request.definition);
  const pairs = request.pairs;
  if (pairs.length === 0 || new Set(pairs).size !== pairs.length) {
    throw new Error("Choose at least one pair, each only once.");
  }
  const unsupported = pairs.filter((pair) => !(PAIRS as readonly string[]).includes(pair));
  if (unsupported.length > 0) throw new Error(`Unsupported pair: ${unsupported.join(", ")}.`);
  const testDays = request.testDays ?? 60;
  if (!Number.isFinite(testDays) || testDays < 7 || testDays > 365) {
    throw new Error("Test windows must be between 7 and 365 days.");
  }

  const results: StrategyWalkForwardResult[] = [];
  for (let index = 0; index < pairs.length; index += 1) {
    const symbol = pairs[index];
    if (signal?.aborted) throw new TestCancelledError();
    onProgress?.({ stage: "loading", pair: symbol, done: index, total: pairs.length });
    const [entryCandles, dailyCandles] = await Promise.all([
      loadCandles(symbol, definition.entryTimeframe),
      loadCandles(symbol, "D1"),
    ]);
    if (signal?.aborted) throw new TestCancelledError();

    onProgress?.({ stage: "testing", pair: symbol, done: index, total: pairs.length });
    await yieldToEventLoop();
    results.push(
      runWalkForward({
        definition,
        symbol,
        entryCandles,
        dailyCandles,
        costs: request.costs ?? DEFAULT_COSTS,
        testDays,
        tune: request.tune ?? null,
      }),
    );
  }

  if (signal?.aborted) throw new TestCancelledError();
  onProgress?.({ stage: "reporting", done: pairs.length, total: pairs.length });
  return { report: buildReport(results), results };
}
