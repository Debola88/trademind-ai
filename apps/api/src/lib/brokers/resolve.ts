// Which registry markets a broker account offers, and under which symbol.
//
// Brokers that also list shares can have a stock ticker that shares a
// market's alternative name: GOLD (Barrick Gold), DOW (Dow Inc), CL
// (Colgate). So where an adapter offers ranked candidates, each one's live
// price is compared with the market's own latest close before it is used,
// and a candidate priced like something else is passed over.

import { isEnabled } from "@trademind/shared/flags";
import { INSTRUMENTS } from "@trademind/shared/instruments/registry";
import { latestPairCloses } from "../market-data/conversion";
import type { BrokerAdapter, Connection, SymbolCandidate } from "./types";

/**
 * How close a candidate's price must be to the market's latest stored close.
 * The market's own name (XAUUSD, US30, NVDA) only has to be on the same scale,
 * which allows for stored prices a few days old and real moves since. An
 * alternative name (GOLD, DOW, CL) can be a stock ticker priced in the same
 * range by chance, so it must be close.
 */
export const PRICE_BANDS = { ownName: { low: 0.5, high: 2 }, alternative: { low: 0.85, high: 1.18 } };
/** Ranks from brokerSymbolRank up to this are the market's own name or main alias. */
const OWN_NAME_RANK = 3;

export type ResolveDeps = {
  /** Latest stored close per registry market (e.g. { "XAU/USD": 3713.7 }). */
  references: (markets: string[]) => Promise<Record<string, number>>;
  /**
   * Time allowed for price checks (each is a broker request; cTrader opens a
   * session for each). Past it, the remaining markets are settled without one.
   */
  budgetMs?: number;
  now?: () => number;
};

/** Default time for price checks, leaving room inside a 60-second request for the rest of connecting. */
export const DEFAULT_CHECK_BUDGET_MS = 35_000;

const realDeps: ResolveDeps = { references: (markets) => latestPairCloses(markets) };

/** Every market the app offers (FX, and CFDs when switched on) that this account can trade. */
export async function resolveSymbolMap(adapter: BrokerAdapter, connection: Connection, deps: Partial<ResolveDeps> = {}): Promise<Record<string, string>> {
  const candidates = INSTRUMENTS.filter((instrument) => instrument.assetClass === "fx" || isEnabled("cfd"));
  if (adapter.symbolCandidates) return checkedByPrice(adapter, connection, await adapter.symbolCandidates(connection, candidates), { ...realDeps, ...deps });
  if (adapter.resolveSymbols) return adapter.resolveSymbols(connection, candidates);
  const map: Record<string, string> = {};
  // A few at a time, to stay inside brokers' request limits.
  for (let start = 0; start < candidates.length; start += 4) {
    const batch = candidates.slice(start, start + 4);
    const found = await Promise.all(batch.map((instrument) => adapter.resolveSymbol(connection, instrument).catch(() => null)));
    batch.forEach((instrument, index) => {
      if (found[index]) map[instrument.symbol] = found[index]!;
    });
  }
  return map;
}

/**
 * For each market, the first candidate whose live price is close to the
 * market's own. A market whose candidates are all priced like something else
 * is left out (shown as not available) rather than mapped to the wrong thing.
 * When a price cannot be checked (no stored price, no quote from the broker,
 * or the time for checks has run out), only the market's own or main name is
 * used; an alternative name, which may be a stock ticker, is not.
 */
async function checkedByPrice(adapter: BrokerAdapter, connection: Connection, ranked: Record<string, SymbolCandidate[]>, deps: ResolveDeps) {
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? DEFAULT_CHECK_BUDGET_MS);
  const markets = Object.keys(ranked).filter((market) => ranked[market].length > 0);
  const references = await deps.references(markets).catch(() => ({} as Record<string, number>));
  const map: Record<string, string> = {};
  const unchecked = (list: SymbolCandidate[]) => list.find((candidate) => candidate.rank <= OWN_NAME_RANK)?.symbol;
  const pick = async (market: string) => {
    const list = ranked[market];
    const reference = references[market];
    if (!(reference > 0) || now() > deadline) {
      const symbol = unchecked(list);
      if (symbol) map[market] = symbol;
      return;
    }
    let priced = false;
    for (const candidate of list) {
      if (now() > deadline) break;
      const quote = await adapter.quote(connection, candidate.symbol).catch(() => null);
      if (!quote) continue;
      priced = true;
      const band = candidate.rank <= OWN_NAME_RANK ? PRICE_BANDS.ownName : PRICE_BANDS.alternative;
      const ratio = (quote.bid + quote.ask) / 2 / reference;
      if (ratio >= band.low && ratio <= band.high) {
        map[market] = candidate.symbol;
        return;
      }
    }
    if (!priced) {
      const symbol = unchecked(list);
      if (symbol) map[market] = symbol;
    }
  };
  // A few at a time, to stay inside brokers' request limits.
  for (let start = 0; start < markets.length; start += 4) {
    await Promise.all(markets.slice(start, start + 4).map(pick));
  }
  return map;
}
