// Which candles a trade chart shows: some context before the entry, the whole
// trade, and a little after the exit (or up to now for an open trade).

export type ChartTimeframe = "15min" | "1h" | "4h" | "1day";

export const TIMEFRAME_MS: Record<ChartTimeframe, number> = {
  "15min": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1day": 24 * 60 * 60_000,
};

const BEFORE = 60;
const AFTER = 15;
/** The most candles a chart asks for; longer trades switch to a larger timeframe. */
export const MAX_CANDLES = 600;

/** A strategy's entry timeframe (H1, H4, M15, D1) as a stored candle timeframe. */
export function storedTimeframe(entryTimeframe: string | null | undefined): ChartTimeframe {
  return entryTimeframe === "M15" ? "15min" : entryTimeframe === "H4" ? "4h" : entryTimeframe === "D1" ? "1day" : "1h";
}

/**
 * The time range to load for a trade. Weekends and closed hours mean fewer
 * candles than the span suggests, which only makes the chart shorter.
 */
export function tradeWindow(entryTime: string, exitTime: string | null, timeframe: ChartTimeframe, nowMs = Date.now()) {
  const order: ChartTimeframe[] = ["15min", "1h", "4h", "1day"];
  const entryMs = Date.parse(entryTime);
  const endMs = exitTime ? Date.parse(exitTime) : nowMs;
  // A trade too long for the chosen timeframe is shown on the next larger one.
  let chosen = timeframe;
  while ((endMs - entryMs) / TIMEFRAME_MS[chosen] + BEFORE + AFTER > MAX_CANDLES && chosen !== "1day") {
    chosen = order[order.indexOf(chosen) + 1];
  }
  const step = TIMEFRAME_MS[chosen];
  return {
    timeframe: chosen,
    from: new Date(entryMs - BEFORE * step),
    to: new Date(Math.min(endMs + AFTER * step, nowMs)),
  };
}
