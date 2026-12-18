// "Why did this trade lose?" in plain words, from what is known about one
// closed trade: where it entered and exited, the stop, how long it lasted and
// when it opened. These are observations and likely contributors, not proof;
// a single loss usually has no cause beyond the odds the strategy was built on.

import { getInstrument } from "../instruments/registry.mjs";
import { NEWS_EVENTS, newsBlackout } from "../strategy-dsl/news-windows.mjs";

const MINUTE = 60_000;
const inReleaseWindow = newsBlackout({ events: Object.keys(NEWS_EVENTS), minutesBefore: 30, minutesAfter: 30 });

function duration(ms) {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 90) return `${minutes} minutes`;
  const hours = minutes / 60;
  return hours < 48 ? `${hours.toFixed(1)} hours` : `${(hours / 24).toFixed(1)} days`;
}

/**
 * @param {{ symbol: string, side: "Long"|"Short", entry: number, stop: number, target: number|null, current: number, status: "OPEN"|"CLOSED",
 *           pnl: number, riskUsd: number|null, exitReason: string|null, openedAt: string, closedAt: string|null }} trade
 * @returns {Array<{ kind: "result" | "why" | "note", text: string }>}
 */
export function explainTrade(trade) {
  if (trade.status !== "CLOSED") return [{ kind: "note", text: "This trade is still open, so there is no result to explain yet." }];
  const lines = [];
  const r = trade.riskUsd && trade.riskUsd > 0 ? trade.pnl / trade.riskUsd : null;
  const reason = (trade.exitReason ?? "").toLowerCase();
  const pip = getInstrument(trade.symbol)?.pipSize ?? null;
  const stopDistance = Math.abs(trade.entry - trade.stop);
  const stopText = pip ? `${(stopDistance / pip).toFixed(1)} ${trade.symbol.includes("/") ? "pips" : "points"}` : `${Number(stopDistance.toPrecision(5))}`;
  const heldMs = trade.closedAt ? Date.parse(trade.closedAt) - Date.parse(trade.openedAt) : null;

  if (trade.pnl >= 0) {
    lines.push({ kind: "result", text: `This trade ${trade.pnl > 0 ? "made money" : "broke even"}${r === null ? "" : ` (${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}R)`}. Nothing to explain: it is the strategy working as tested.` });
    return lines;
  }

  lines.push({ kind: "result", text: `This trade lost${r === null ? "" : ` ${Math.abs(r).toFixed(2)}R`}. ${trade.side === "Long" ? "Price fell" : "Price rose"} against it.` });

  const stoppedOut = reason === "stop" || reason.startsWith("stop");
  if (reason.includes("time stop")) {
    lines.push({ kind: "why", text: "It was closed by the time stop: price went neither to the target nor to the stop in time, and the strategy closes such trades instead of waiting." });
  } else if (reason.includes("weekend")) {
    lines.push({ kind: "why", text: "It was closed before the weekend, as the strategy's rules say, while it was behind." });
  } else if (reason.includes("rule exit")) {
    lines.push({ kind: "why", text: "One of the strategy's exit rules became true, so it closed the trade at the candle's close while it was behind, before the stop was reached." });
  } else if (stoppedOut) {
    lines.push({ kind: "why", text: `Price reached the stop, ${stopText} from the entry. The stop is where the strategy said the idea was wrong, so this is the planned way for a trade to lose.` });
  } else if (trade.exitReason) {
    lines.push({ kind: "why", text: `It closed because: ${trade.exitReason}.` });
  }

  if (r !== null && r < -1.15) {
    lines.push({ kind: "why", text: `It lost more than the 1R planned. That is usually slippage at the stop, a price gap, or costs. Execution Quality shows how your broker has been filling.` });
  }
  if (heldMs !== null && heldMs >= 0 && heldMs < 60 * MINUTE && stoppedOut) {
    lines.push({ kind: "why", text: `It was stopped out within ${duration(Math.max(heldMs, MINUTE))}. A very quick stop often means a sharp spike, such as news, or a stop that is tight for how much this market normally moves.` });
  } else if (heldMs !== null && heldMs > 0) {
    lines.push({ kind: "note", text: `It was open for ${duration(heldMs)}.` });
  }

  const openedMs = Date.parse(trade.openedAt);
  if (Number.isFinite(openedMs) && inReleaseWindow(openedMs)) {
    lines.push({ kind: "why", text: "It opened within 30 minutes of the usual time of a major data release (US 08:30 or 14:00 New York, UK 07:00 London, euro area 10:00 Berlin). Prices jump around then. The tester has a setting to stay out of these windows; test it with and without." });
  }
  const opened = new Date(openedMs);
  if (Number.isFinite(openedMs) && opened.getUTCDay() === 5 && opened.getUTCHours() >= 18) {
    lines.push({ kind: "why", text: "It opened late on a Friday, when markets are thin before the weekend." });
  }

  lines.push({ kind: "note", text: "A loss that follows the rules is part of the plan. What matters is the average over many trades, shown in the strategy's health light, not any single trade." });
  return lines;
}
