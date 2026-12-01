// Exchange rates for turning P&L into US dollars, from stored daily closes.
// Only markets quoted outside USD need this (GER40, UK100, EUR/GBP); FX pairs
// such as USD/JPY convert with their own price.

import type { PoolClient } from "pg";
import { getInstrument, usdConversionSymbol } from "@trademind/shared/instruments/registry";
import { getPool } from "../market-data-store";
import { providerLabel } from "./providers";

type Db = Pick<PoolClient, "query">;

/**
 * Latest daily close of every conversion pair the given markets need, as a
 * rates map ({ "EUR/USD": 1.08 }). Markets that need none add nothing.
 */
export async function latestConversionRates(symbols: string[], db: Db = getPool()): Promise<Record<string, number>> {
  const needed = new Set<string>();
  for (const symbol of symbols) {
    const instrument = getInstrument(symbol);
    const pair = instrument ? usdConversionSymbol(instrument) : null;
    if (pair) needed.add(pair);
  }
  const rates: Record<string, number> = {};
  for (const pair of needed) {
    const result = await db.query<{ close: string }>(
      `SELECT close::text FROM market_candles
        WHERE symbol = $1 AND timeframe = '1day' AND source = $2
        ORDER BY candle_time DESC LIMIT 1`,
      [pair, providerLabel(getInstrument(pair)!.dataSource)],
    );
    const close = Number(result.rows[0]?.close);
    if (close > 0) rates[pair] = close;
  }
  return rates;
}

/**
 * The FX pairs needed to value a market in an account's currency: the
 * market's own USD conversion pair and the pair between USD and the account
 * currency. A currency with no registry pair (for example NGN) adds nothing,
 * and sizing then refuses the trade with a clear message.
 */
export function pairsForAccount(symbol: string, accountCurrency: string): string[] {
  const pairs = new Set<string>();
  const instrument = getInstrument(symbol);
  if (instrument) {
    const conversion = usdConversionSymbol(instrument);
    if (conversion) pairs.add(conversion);
    if (instrument.assetClass === "fx") pairs.add(instrument.symbol);
  }
  for (const candidate of [`${accountCurrency}/USD`, `USD/${accountCurrency}`]) {
    if (getInstrument(candidate)) pairs.add(candidate);
  }
  return [...pairs];
}

/** Latest daily close of each FX pair, as a rates map. */
export async function latestPairCloses(pairs: string[], db: Db = getPool()): Promise<Record<string, number>> {
  const rates: Record<string, number> = {};
  for (const pair of new Set(pairs)) {
    const instrument = getInstrument(pair);
    if (!instrument) continue;
    const result = await db.query<{ close: string }>(
      `SELECT close::text FROM market_candles WHERE symbol = $1 AND timeframe = '1day' AND source = $2
        ORDER BY candle_time DESC LIMIT 1`,
      [pair, providerLabel(instrument.dataSource)],
    );
    const close = Number(result.rows[0]?.close);
    if (close > 0) rates[pair] = close;
  }
  return rates;
}
