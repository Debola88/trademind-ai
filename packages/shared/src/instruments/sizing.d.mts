import type { Instrument } from "./registry.mjs";

export type Rates = Record<string, number>;
export type Costs = Instrument["defaultCosts"];

export declare class ConversionError extends Error {
  constructor(from: string, to: string);
}

export declare function conversionRate(from: string, to: string, rates?: Rates): number;
export declare function convert(amount: number, from: string, to: string, rates?: Rates): number;
export declare function pointValuePerLot(instrument: Instrument, price: number, accountCurrency?: string, rates?: Rates): number;
export declare function notionalPerLot(instrument: Instrument, price: number, accountCurrency?: string, rates?: Rates): number;

export type PositionSize =
  | {
      lots: number;
      units: number;
      riskAmount: number;
      riskPerLot: number;
      pointValue: number;
      notional: number;
      marginRequired: number;
      effectiveLeverage: number;
      cappedBy: "leverage" | null;
      rejected?: never;
    }
  | {
      lots: 0;
      rejected: "no_stop_distance" | "below_minimum_size" | "leverage";
      minLots?: number;
      riskPerLot?: number;
      pointValue?: number;
    };

export declare function positionSize(options: {
  instrument: Instrument;
  balance: number;
  riskPercent: number;
  entry: number;
  stopLoss: number;
  accountCurrency?: string;
  rates?: Rates;
  costs?: Costs;
  maxLeverage?: number;
}): PositionSize;

export declare function financingAmount(options: {
  instrument: Instrument;
  direction: "BUY" | "SELL";
  lots: number;
  price: number;
  days: number;
  accountCurrency?: string;
  rates?: Rates;
}): number;
