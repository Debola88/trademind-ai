/// <reference lib="webworker" />
// Runs strategy tests off the page's main thread so the UI stays responsive.
// The page cancels a test by terminating this worker.
import { decodeCandles } from "@trademind/shared/tester/candle-codec";
import { withSettings, type StabilityCell } from "@trademind/shared/backtest/stability";
import { runStrategyTest, type CandleLoader, type TestRequest } from "./run-test";

/** One stability-map job: the strategy tested at every pair of values of two settings. */
export type GridRequest = Omit<TestRequest, "definition"> & {
  definition: unknown;
  a: { path: string; values: number[] };
  b: { path: string; values: number[] };
};

export type WorkerRequest = { type: "run"; id: number; runId: string; request: TestRequest } | { type: "grid"; id: number; runId: string; request: GridRequest };
export type WorkerMessage =
  | { type: "progress"; id: number; progress: Parameters<NonNullable<Parameters<typeof runStrategyTest>[0]["onProgress"]>>[0] }
  | { type: "result"; id: number; outcome: Awaited<ReturnType<typeof runStrategyTest>> }
  | { type: "grid-progress"; id: number; done: number; total: number }
  | { type: "grid-result"; id: number; cells: StabilityCell[] }
  | { type: "error"; id: number; message: string };

const cache = new Map<string, ReturnType<typeof decodeCandles>>();

// Every download names the registered test it belongs to; the server refuses
// candles to anything else.
const candleLoader = (runId: string): CandleLoader => async (symbol, timeframe) => {
  const key = `${symbol}|${timeframe}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const response = await fetch(
    `/api/tester/candles?${new URLSearchParams({ symbol, timeframe, run: runId })}`,
    { credentials: "same-origin" },
  );
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : `Could not load ${symbol} ${timeframe} candles (HTTP ${response.status}).`;
    throw new Error(message);
  }
  const candles = decodeCandles(body);
  cache.set(key, candles);
  return candles;
};

/** Tests every cell of the grid; prices are downloaded once and reused for each cell. */
async function runGrid(message: Extract<WorkerRequest, { type: "grid" }>, post: (reply: WorkerMessage) => void) {
  const { a, b, definition, ...rest } = message.request;
  const loader = candleLoader(message.runId);
  const cells: StabilityCell[] = [];
  const total = a.values.length * b.values.length;
  for (const valueA of a.values) {
    for (const valueB of b.values) {
      const changed = withSettings(definition, { path: a.path, value: valueA }, { path: b.path, value: valueB });
      if (!changed) {
        cells.push({ a: valueA, b: valueB, trades: 0, avgR: null, winRatePct: null, invalid: true });
      } else {
        const { report } = await runStrategyTest({ request: { ...rest, definition: changed }, loadCandles: loader });
        cells.push({
          a: valueA,
          b: valueB,
          trades: report.tradeCount,
          avgR: report.tradeCount > 0 ? report.pooled.avgR : null,
          winRatePct: report.tradeCount > 0 ? report.pooled.winRatePct : null,
        });
      }
      post({ type: "grid-progress", id: message.id, done: cells.length, total });
    }
  }
  post({ type: "grid-result", id: message.id, cells });
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  const post = (reply: WorkerMessage) => self.postMessage(reply);
  if (message.type === "grid") {
    try {
      await runGrid(message, post);
    } catch (error) {
      post({ type: "error", id: message.id, message: error instanceof Error ? error.message : "The stability map failed unexpectedly." });
    }
    return;
  }
  if (message.type !== "run") return;
  try {
    const outcome = await runStrategyTest({
      request: message.request,
      loadCandles: candleLoader(message.runId),
      onProgress: (progress) => post({ type: "progress", id: message.id, progress }),
    });
    post({ type: "result", id: message.id, outcome });
  } catch (error) {
    post({
      type: "error",
      id: message.id,
      message: error instanceof Error ? error.message : "The test failed unexpectedly.",
    });
  }
};
