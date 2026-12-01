import type { ExitReason } from "../backtest/trade-exit.mjs";
import type { Instrument } from "../instruments/registry.mjs";
import type { DslCandle, DslSignal, PreparedStrategy } from "../strategy-dsl/interpreter.mjs";

export declare function lastClosedIndex(candles: DslCandle[], entryMs: number, nowMs: number): number;

export declare function evaluateLatestSignal(input: {
  prepared: PreparedStrategy;
  entryMs: number;
  nowMs: number;
}): { index: number; signal: DslSignal | null; fresh: boolean; closedAtMs: number | null };

export declare function isLastCandleBeforeWeekend(instrument: Instrument, time: string, entryMs: number): boolean;

export type PaperEntryPlan =
  | {
      ok: true;
      side: "Long" | "Short";
      direction: "BUY" | "SELL";
      entry: number;
      mid: number;
      spreadPoints: number;
      costPoints: number;
      lots: number;
      riskUsd: number;
      rewardRisk: number | null;
      commissionUsd: number;
    }
  | { ok: false; reason: string };

export declare function planPaperEntry(input: {
  instrument: Instrument;
  signal: Pick<DslSignal, "direction" | "stopLoss" | "takeProfit">;
  quote: { bid: number; ask: number };
  balance: number;
  riskPercent: number;
  minRewardRisk?: number;
  rates?: Record<string, number>;
  maxLeverage?: number;
}): PaperEntryPlan;

export type OpenTradeState = {
  direction: "BUY" | "SELL";
  stopLoss: number;
  takeProfit: number | null;
};

export declare function walkOpenTrade(input: {
  trade: OpenTradeState;
  prepared: PreparedStrategy;
  instrument: Instrument;
  entryMs: number;
  entryIndex: number;
  fromIndex: number;
  toIndex: number;
}):
  | { closed: { reason: ExitReason; price: number; index: number; time: string; closedAtMs: number }; lastIndex: number }
  | { closed: null; lastIndex: number; mark: number | null };

export declare function paperTradePnl(input: {
  instrument: Instrument;
  trade: { direction: "BUY" | "SELL"; entry: number; lots: number; commissionUsd: number; openedAtMs: number };
  price: number;
  untilMs: number;
  rates?: Record<string, number>;
}): { pnl: number; financing: number };
