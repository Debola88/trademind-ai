import type { Instrument } from "../instruments/registry.mjs";

export type BrokerOrderPlan =
  | { ok: true; entry: number; units: number; lots: number; riskAmount: number; riskPercent: number; rewardRisk: number | null; cappedBy: "leverage" | null }
  | { ok: false; reason: string };

export declare function planBrokerOrder(input: {
  instrument: Instrument;
  signal: { direction: "BUY" | "SELL"; stopLoss: number; takeProfit: number | null };
  quote: { bid: number; ask: number };
  balance: number;
  accountCurrency: string;
  rates?: Record<string, number>;
  strategyRiskPercent: number;
  minRewardRisk?: number;
  limits: { maxRiskPercent: number; maxLeverage: number; maxOpenPositions: number; maxDailyLossPercent: number };
  openPositions: number;
  lossToday: number;
}): BrokerOrderPlan;
