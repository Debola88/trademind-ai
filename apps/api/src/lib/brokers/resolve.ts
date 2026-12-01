// Which registry markets a broker account offers, and under which symbol.

import { isEnabled } from "@trademind/shared/flags";
import { INSTRUMENTS } from "@trademind/shared/instruments/registry";
import type { BrokerAdapter, Connection } from "./types";

/** Every market the app offers (FX, and CFDs when switched on) that this account can trade. */
export async function resolveSymbolMap(adapter: BrokerAdapter, connection: Connection): Promise<Record<string, string>> {
  const candidates = INSTRUMENTS.filter((instrument) => instrument.assetClass === "fx" || isEnabled("cfd"));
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
