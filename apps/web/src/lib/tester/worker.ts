/// <reference lib="webworker" />
// Runs strategy tests off the page's main thread so the UI stays responsive.
// The page cancels a test by terminating this worker.
import { decodeCandles } from "@trademind/shared/tester/candle-codec";
import { runStrategyTest, type CandleLoader, type TestRequest } from "./run-test";

export type WorkerRequest = { type: "run"; id: number; runId: string; request: TestRequest };
export type WorkerMessage =
  | { type: "progress"; id: number; progress: Parameters<NonNullable<Parameters<typeof runStrategyTest>[0]["onProgress"]>>[0] }
  | { type: "result"; id: number; outcome: Awaited<ReturnType<typeof runStrategyTest>> }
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

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.type !== "run") return;
  const post = (reply: WorkerMessage) => self.postMessage(reply);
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
