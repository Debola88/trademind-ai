import { isEnabled } from "@trademind/shared/flags";
import { getInstrument, type Instrument } from "@trademind/shared/instruments/registry";

/**
 * The registry instrument for a request's symbol, or null when it is unknown
 * or is a CFD while CFDs are switched off, or is a signal-only reference market. Routes answer null with 400, so a
 * disabled market looks the same as one that does not exist.
 */
export function availableInstrument(
  symbol: string | null | undefined,
  options: { allowReference?: boolean } = {},
): Instrument | null {
  const instrument = symbol ? getInstrument(symbol) : null;
  if (!instrument) return null;
  // Signal-only markets (US10Y, DE10Y) are never offered as markets to view or trade; only the tester's
  // candle download for a test that reads them, and the refresh job's freshness check, ask for them.
  if (instrument.referenceOnly && !options.allowReference) return null;
  if (instrument.assetClass !== "fx" && !isEnabled("cfd")) return null;
  return instrument;
}

export const UNSUPPORTED_MARKET = "This market is not available.";
