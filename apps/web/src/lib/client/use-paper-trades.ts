"use client";

import { useCallback, useEffect, useState } from "react";
import { calculateRiskBasedLotSize } from "@trademind/shared/paper-trade-math";
import type { PaperRiskPolicy, Position } from "@trademind/shared/trademind-types";
import { isPaperRiskPolicy, isPendingPaperOrder, isPositionList, pendingPaperOrderStorageKey, type PendingPaperOrder } from "./response-guards";

const REFRESH_MS = 30_000;

const errorFrom = (payload: unknown, fallback: string) =>
  payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : fallback;

/** Hands a signal's levels to the Paper Trading form. Returns false when browser storage is unavailable. */
export function savePendingPaperOrder(order: PendingPaperOrder): boolean {
  try {
    sessionStorage.setItem(pendingPaperOrderStorageKey, JSON.stringify(order));
    return true;
  } catch (error) {
    console.error("Unable to save the pending paper order.", error);
    return false;
  }
}

/** The levels handed over by savePendingPaperOrder, once, if they are still usable. */
function takePendingPaperOrder(): PendingPaperOrder | null {
  const saved = sessionStorage.getItem(pendingPaperOrderStorageKey);
  if (!saved) return null;
  sessionStorage.removeItem(pendingPaperOrderStorageKey);
  const order: unknown = JSON.parse(saved);
  if (!isPendingPaperOrder(order)) return null;
  const entry = Number(order.entry);
  const levelsMatchSide =
    order.side === "BUY"
      ? Number(order.stop) < entry && Number(order.target) > entry
      : Number(order.stop) > entry && Number(order.target) < entry;
  return levelsMatchSide ? order : null;
}

/**
 * Paper trades (refreshed every 30 seconds), the risk policy, and the order
 * form on the Paper Trading page. The lot size follows the risk policy until
 * the user types their own. `notify` shows the shell's toast.
 */
export function usePaperTrades({ onPaperTradingPage, notify }: { onPaperTradingPage: boolean; notify: (message: string) => void }) {
  const [positions, setPositions] = useState<Position[]>([]);
  const [riskPolicy, setRiskPolicy] = useState<PaperRiskPolicy | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [pair, setPair] = useState("EUR/USD");
  const [size, setSize] = useState("0.00");
  const [autoSize, setAutoSize] = useState(true);
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [target, setTarget] = useState("");

  // Size the order from the risk policy while auto-sizing is on.
  useEffect(() => {
    if (!autoSize || !riskPolicy) return;
    const entryPrice = Number(entry);
    const stopPrice = Number(stop);
    if (!Number.isFinite(entryPrice) || !Number.isFinite(stopPrice) || entryPrice <= 0 || stopPrice <= 0 || entryPrice === stopPrice) return;
    setSize(calculateRiskBasedLotSize({ symbol: pair, entry: entryPrice, stop: stopPrice, maxRiskUsd: riskPolicy.maxRiskUsd }).toFixed(2));
  }, [autoSize, riskPolicy, entry, pair, stop]);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch("/api/paper-trades", { cache: "no-store" });
        const payload: unknown = await response.json();
        if (!response.ok || !payload || typeof payload !== "object" || !("trades" in payload) || !isPositionList(payload.trades) || !("riskPolicy" in payload) || !isPaperRiskPolicy(payload.riskPolicy)) {
          throw new Error(errorFrom(payload, "Paper-trade storage returned an invalid response."));
        }
        if (active) {
          setPositions(payload.trades);
          setRiskPolicy(payload.riskPolicy);
          setError(null);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Paper-trade storage is unavailable.");
      }
    }
    void refresh();
    const interval = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  // Arriving on Paper Trading from a signal: fill the form with its levels.
  useEffect(() => {
    if (!onPaperTradingPage) return;
    try {
      const order = takePendingPaperOrder();
      if (!order) return;
      setPair(order.pair);
      setSide(order.side);
      setEntry(order.entry);
      setStop(order.stop);
      setTarget(order.target);
      setAutoSize(true);
      notify(`${order.pair} signal levels loaded into the paper order.`);
    } catch (cause) {
      console.error("Unable to restore the pending paper order.", cause);
      notify("The paper order could not be loaded. Please select the signal again.");
    }
    // Only arriving on the page re-reads the hand-off; notify is the shell's stable toast.
  }, [onPaperTradingPage]);

  const place = useCallback(async () => {
    const values = [Number(entry), Number(stop), Number(target), Number(size)];
    const [entryPrice, stopPrice, targetPrice] = values;
    if (!values.every(Number.isFinite) || values.some((value) => value <= 0)) {
      notify("Enter valid positive order values.");
      return;
    }
    if (side === "BUY" ? !(stopPrice < entryPrice && targetPrice > entryPrice) : !(stopPrice > entryPrice && targetPrice < entryPrice)) {
      notify("Check the order levels: stop loss and take profit must be on the correct side of entry.");
      return;
    }
    try {
      const response = await fetch("/api/paper-trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: pair, side: side === "BUY" ? "Long" : "Short", sizeLots: Number(size), entry: entryPrice, stop: stopPrice, target: targetPrice }),
      });
      const payload: unknown = await response.json();
      if (!response.ok || !payload || typeof payload !== "object" || !("trades" in payload) || !isPositionList(payload.trades) || !("riskPolicy" in payload) || !isPaperRiskPolicy(payload.riskPolicy)) {
        throw new Error(errorFrom(payload, "Paper trade could not be saved."));
      }
      setPositions(payload.trades);
      setRiskPolicy(payload.riskPolicy);
      notify(`Paper trade saved for ${pair}. No real order was sent.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Paper trade could not be saved.");
    }
  }, [entry, stop, target, size, side, pair, notify]);

  const update = useCallback(
    async (id: string, action: "close" | "journal", journal?: string) => {
      try {
        const response = await fetch("/api/paper-trades", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, action, ...(journal === undefined ? {} : { journal }) }),
        });
        const payload: unknown = await response.json();
        if (!response.ok || !payload || typeof payload !== "object" || !("trades" in payload) || !isPositionList(payload.trades)) {
          throw new Error(errorFrom(payload, "Paper trade could not be updated."));
        }
        setPositions(payload.trades);
        notify(action === "close" ? "Paper trade closed or settled against the latest completed stored candle." : "Journal entry saved.");
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : "Paper trade could not be updated.");
      }
    },
    [notify],
  );

  return {
    positions,
    openPositions: positions.filter((position) => position.status === "OPEN"),
    riskPolicy,
    error,
    form: { side, setSide, pair, setPair, size, setSize, autoSize, setAutoSize, entry, setEntry, stop, setStop, target, setTarget },
    place,
    update,
  };
}
