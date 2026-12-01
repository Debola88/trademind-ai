// One entry point for prices, whatever company supplies them. Each registry
// instrument names its `dataSource`; this file maps that to the right client.
// Adding or replacing a data vendor only touches this file and the client.

import type { DataSource, Instrument } from "@trademind/shared/instruments/registry";
import { openHoursPerWeek } from "@trademind/shared/instruments/trading-hours";
import { fetchTiingoCandles, fetchTiingoFxQuote, fetchTiingoTopOfBook } from "../tiingo-market-data.mjs";
import { fetchOandaCandles, fetchOandaQuote } from "./oanda-candles.mjs";

export type ProviderTimeframe = "15min" | "1h" | "4h" | "1day";
export type ProviderCandle = { time: string; open: number; high: number; low: number; close: number };
export type ProviderQuote = { bid: number; ask: number; quoteTimestamp: string; estimated?: boolean };

/** The label stored in market_candles.source for each data source. */
export function providerLabel(source: DataSource): "Tiingo" | "OANDA" {
  return source === "oanda" ? "OANDA" : "Tiingo";
}

function tiingoKey() {
  const apiKey = process.env.TIINGO_API_KEY;
  if (!apiKey) throw new Error("TIINGO_API_KEY is not configured on the server.");
  return apiKey;
}

function oandaSymbol(instrument: Instrument) {
  const symbol = instrument.brokerSymbols.oanda;
  if (!symbol) throw new Error(`${instrument.symbol} has no OANDA instrument name in the registry.`);
  return symbol;
}

export async function fetchProviderCandles(
  instrument: Instrument,
  timeframe: ProviderTimeframe,
  count: number,
): Promise<{ candles: ProviderCandle[]; skippedInvalidCandleTimes: string[] }> {
  switch (instrument.dataSource) {
    case "tiingo-fx":
      return fetchTiingoCandles({ apiKey: tiingoKey(), symbol: instrument.symbol, timeframe, count, market: "fx" });
    case "tiingo-crypto":
      return fetchTiingoCandles({ apiKey: tiingoKey(), symbol: instrument.symbol, timeframe, count, market: "crypto" });
    case "tiingo-iex":
      return fetchTiingoCandles({ apiKey: tiingoKey(), symbol: instrument.symbol, timeframe, count, market: "iex" });
    case "oanda":
      return fetchOandaCandles({ instrument: oandaSymbol(instrument), timeframe, count, hoursPerWeek: openHoursPerWeek(instrument) });
    default:
      throw new Error(`No price source is configured for ${instrument.symbol}.`);
  }
}

export async function fetchProviderQuote(instrument: Instrument): Promise<ProviderQuote> {
  switch (instrument.dataSource) {
    case "tiingo-fx":
      return fetchTiingoFxQuote({ apiKey: tiingoKey(), symbol: instrument.symbol });
    case "tiingo-crypto":
      return fetchTiingoTopOfBook({ apiKey: tiingoKey(), symbol: instrument.symbol, market: "crypto" });
    case "tiingo-iex":
      return fetchTiingoTopOfBook({ apiKey: tiingoKey(), symbol: instrument.symbol, market: "iex" });
    case "oanda":
      return fetchOandaQuote({ instrument: oandaSymbol(instrument) });
    default:
      throw new Error(`No price source is configured for ${instrument.symbol}.`);
  }
}
