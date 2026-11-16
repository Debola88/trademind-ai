// The server's clock, as seen from the browser.
//
// Which candles count as closed, whether a plan is still inside its entry
// window and whether a quote is fresh all depend on the current time. A phone
// or laptop clock can be minutes (or a time zone) wrong, so those decisions use
// the server's time instead: every market response carries `serverTime`, and
// the difference from the device clock is remembered here.

let offsetMs = 0;

/** Differences smaller than this are network delay, not a wrong clock. */
const IGNORE_BELOW_MS = 2_000;

/**
 * Records the server time from a response. `receivedAtMs` is the device time
 * when the response arrived. Invalid values are ignored.
 */
export function noteServerTime(serverTime: unknown, receivedAtMs: number = Date.now()) {
  if (typeof serverTime !== "string") return;
  const serverMs = Date.parse(serverTime);
  if (!Number.isFinite(serverMs) || !Number.isFinite(receivedAtMs)) return;
  const difference = serverMs - receivedAtMs;
  offsetMs = Math.abs(difference) < IGNORE_BELOW_MS ? 0 : difference;
}

/** The current time by the server's clock, in milliseconds. */
export function serverNow(deviceNowMs: number = Date.now()) {
  return deviceNowMs + offsetMs;
}

/** How far the device clock is from the server's, in milliseconds (0 if close). */
export function serverClockOffsetMs() {
  return offsetMs;
}
