"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BrainCircuit, ChevronRight, X } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import { getInstrument, ORIGINAL_FX_PAIRS } from "@trademind/shared/instruments/registry";
import { isCurrentQuoteFresh, validateActualEntryPrice } from "@trademind/shared/trade-plan-window";
import type { Signal } from "@trademind/shared/trademind-types";
import { cx, formatPrice } from "@/components/pages/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isCurrentTiingoQuote, type CurrentTiingoQuote } from "@/lib/client/response-guards";
import { noteServerTime, serverNow } from "@/lib/server-clock";
import { useFeatures } from "@/lib/client/use-features";

// The detail view of one official-strategy signal: its setup, levels and data
// freshness, the optional AI review, and loading it into a paper order at the
// price the user can actually get.

function formatNigeriaTime(timestamp: string) {
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
}

export function SignalModal({
  signal,
  onClose,
  onAccept,
  onReject,
}: {
  signal: Signal;
  onClose: () => void;
  onAccept: (actualEntry: number, quoteTimestamp: string) => void;
  onReject: () => void;
}) {
  // Paid AI reviews are off unless NEXT_PUBLIC_AI_REVIEWS_ENABLED is true.
  const aiReviews = useFeatures()?.aiReviews ?? false;
  const [actualEntryInput, setActualEntryInput] = useState("");
  const [quote, setQuote] = useState<CurrentTiingoQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [nowMs, setNowMs] = useState(() => serverNow());
  const refreshQuote = useCallback(async (abortSignal?: AbortSignal) => {
    setQuoteLoading(true);
    setQuoteError("");
    try {
      const response = await fetch(
        `/api/market/quote?${new URLSearchParams({ symbol: signal.pair })}`,
        { cache: "no-store", signal: abortSignal },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "The current price could not be loaded.";
        throw new Error(message);
      }
      if (!isCurrentTiingoQuote(payload)) {
        throw new Error("The current price could not be read. Try again.");
      }
      if (abortSignal?.aborted) return;
      noteServerTime((payload as { serverTime?: unknown }).serverTime);
      setNowMs(serverNow());
      setQuote(payload);
      setActualEntryInput(
        formatPrice(
          signal.pair,
          signal.direction === "BUY" ? payload.ask : payload.bid,
        ),
      );
    } catch (error) {
      if (!abortSignal?.aborted) {
        setQuote(null);
        setQuoteError(
          error instanceof Error
            ? error.message
            : "The current price is unavailable.",
        );
      }
    } finally {
      if (!abortSignal?.aborted) setQuoteLoading(false);
    }
  }, [signal.direction, signal.pair]);

  // Paper orders are taken on the original four FX pairs; other markets show
  // their plan but no order form (and no quote is fetched for them).
  const paperOrders = (ORIGINAL_FX_PAIRS as readonly string[]).includes(signal.pair);

  useEffect(() => {
    const controller = new AbortController();
    setQuote(null);
    setActualEntryInput("");
    if (paperOrders) void refreshQuote(controller.signal);
    return () => controller.abort();
  }, [refreshQuote, signal.signalKey, paperOrders]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(serverNow()), 5_000);
    return () => window.clearInterval(timer);
  }, []);

  const actualEntry = Number(actualEntryInput);
  const quoteIsFresh = quote?.fresh === true &&
    isCurrentQuoteFresh(quote.quoteTimestamp, nowMs);
  const entryWindowValid = signal.validFrom != null &&
    signal.validUntil != null &&
    nowMs >= Date.parse(signal.validFrom) &&
    nowMs < Date.parse(signal.validUntil);
  const planInvalidated = ["MISSED", "INVALIDATED", "EXPIRED"].includes(
    signal.entryStatus ?? "",
  );
  const entryValidation = signal.direction === "WAIT"
    ? null
    : validateActualEntryPrice({
        direction: signal.direction,
        actualEntry,
        entryMin: signal.entryMin ?? Number.NaN,
        entryMax: signal.entryMax ?? Number.NaN,
        stopLoss: signal.stop,
        takeProfit: signal.target,
      });
  const canLoadPaperOrder =
    paperOrders &&
    signal.direction !== "WAIT" &&
    signal.dataFreshness?.status === "FRESH" &&
    quoteIsFresh &&
    entryWindowValid &&
    !planInvalidated &&
    entryValidation?.valid === true;

  return (
    <div className="space-y-4">
      <div className="modal-header">
        <div>
          <span className={cx("direction-pill", signal.direction.toLowerCase())}>
            {signal.direction === "WAIT" ? "WAIT" : `${signal.direction} SETUP`}
          </span>
          <h2 id="signal-modal-title">
            {signal.pair} <span>{signal.timeframe}</span>
          </h2>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-md border border-zinc-700/80 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800 hover:text-white"
          aria-label="Close signal details"
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>
      <div className="score-row">
        <span className={`confidence-badge ${signal.ruleGrade.toLowerCase()}`}>
          Setup grade {signal.ruleGrade} · not outcome-validated
        </span>
        <span className="muted tiny">RSI {signal.rsi14.toFixed(1)}</span>
      </div>
      <p className="modal-note">{signal.note}</p>
      <div className="modal-stage-grid">
        <div><span>Daily trend</span><strong>{signal.dailyTrend}</strong></div>
        <div><span>{signal.strategyName === "Trend Trading" ? "Momentum" : "Pullback"}</span><strong>{signal.pullbackDetected}</strong></div>
        <div><span>Entry confirmation</span><strong>{signal.entryConfirmation}</strong></div>
        <div><span>Risk validation</span><strong>{signal.riskValidation}</strong></div>
      </div>
      <div className="modal-facts">
        <div>
          <span>Final decision</span>
          <strong>{signal.finalDecision}</strong>
        </div>
        <div>
          <span>EMA20 / EMA50</span>
          <strong>{signal.ema20.toFixed(5)} / {signal.ema50.toFixed(5)}</strong>
        </div>
        <div>
          <span>Price / ATR (14)</span>
          <strong>{signal.price.toFixed(5)} / {signal.atr14.toFixed(5)}</strong>
        </div>
        {signal.strategyName === "Trend Trading" && (
          <div>
            <span>Stochastic K / D</span>
            <strong>
              {signal.stochasticK == null || signal.stochasticD == null
                ? "Unavailable"
                : `${signal.stochasticK.toFixed(1)} / ${signal.stochasticD.toFixed(1)}`}
            </strong>
          </div>
        )}
      </div>
      <div className="modal-facts">
        <div>
          <span>Trend / direction analysis</span>
          <strong>D1 · Daily candles</strong>
        </div>
        <div>
          <span>Entry setup / confirmation</span>
          <strong>{signal.timeframe} · Intraday candles</strong>
        </div>
        <div>
          <span>Take-profit structure</span>
          <strong>{signal.strategyName === "Trend Trading" ? "2R · Confirmed opposite signal exit" : "D1 · Daily swing levels"}</strong>
        </div>
        <div>
          <span>Analysis confirmed · WAT</span>
          <strong>{formatNigeriaTime(signal.time)}</strong>
        </div>
        <div>
          <span>Plan status</span>
          <strong>
            {signal.direction === "WAIT"
              ? signal.dailyTrend !== "Neutral" && signal.pullbackDetected === "Not detected"
                ? `${signal.dailyTrend} bias · awaiting ${signal.strategyName === "Trend Trading" ? "momentum" : "pullback"}`
                : "Awaiting qualified setup"
              : signal.entryStatus === "READY"
                ? "Entry zone ready"
                : signal.entryStatus === "MONITORING"
                  ? "Monitoring for entry"
                  : signal.entryStatus === "STALE"
                    ? "Monitoring data stale · not confirmed"
                  : signal.entryStatus === "MISSED"
                    ? "Entry missed · do not chase"
                    : signal.entryStatus === "INVALIDATED"
                      ? "Invalidated"
                      : signal.entryStatus === "EXPIRED"
                        ? "Expired"
                        : "Upcoming"}
          </strong>
        </div>
        {signal.validFrom && signal.validUntil && (
          <div>
            <span>Plan valid · WAT</span>
            <strong>{formatNigeriaTime(signal.validFrom)}–{formatNigeriaTime(signal.validUntil)}</strong>
          </div>
        )}
      </div>
      <div className="modal-facts">
        {signal.dataFreshness?.status === "STALE" && (
          <div className="modal-fact-warning">
            <span>STRATEGY DATA STALE — NO NEW TRADE</span>
          </div>
        )}
        <div>
          <span>Entry zone · {signal.timeframe}</span>
          <strong>
            {signal.dataFreshness?.status === "STALE"
              ? "—"
              : signal.entryStatus === "READY" && signal.monitorPrice != null
              ? formatPrice(signal.pair, signal.monitorPrice)
              : formatPrice(signal.pair, signal.entry)}
          </strong>
        </div>
        {signal.dataFreshness?.status !== "STALE" &&
          signal.entryMin != null &&
          signal.entryMax != null && (
          <div>
            <span>Planned entry range</span>
            <strong>{formatPrice(signal.pair, signal.entryMin)}–{formatPrice(signal.pair, signal.entryMax)}</strong>
          </div>
        )}
        <div>
          <span>{signal.dataFreshness?.status === "STALE" || signal.direction === "WAIT" ? "Stop loss" : `Stop loss · ${(
            Math.abs(signal.entry - signal.stop) /
            (getInstrument(signal.pair)?.pipSize ?? 0.0001)
          ).toFixed(1)} ${getInstrument(signal.pair)?.assetClass === "fx" ? "pips" : "points"}`}</span>
          <strong>{signal.dataFreshness?.status === "STALE" || signal.direction === "WAIT" ? "—" : formatPrice(signal.pair, signal.stop)}</strong>
        </div>
        <div>
          <span>Take profit</span>
          <strong>{signal.dataFreshness?.status === "STALE" || signal.direction === "WAIT" ? "—" : formatPrice(signal.pair, signal.target)}</strong>
        </div>
        <div>
          <span>TP basis · reward:risk</span>
          <strong>
            {signal.direction === "WAIT"
              ? "No valid target"
              : `${signal.targetBasis ?? "Strategy target"} · ${signal.rr}`}
          </strong>
        </div>
      </div>
      {signal.direction !== "WAIT" && !paperOrders && (
        <p className="rounded-md border border-zinc-800 bg-zinc-900/60 p-3 text-[11px] leading-5 text-zinc-400">
          Paper orders for {signal.marketName ?? signal.pair} are not available yet; they are taken on EUR/USD, GBP/USD, USD/JPY and AUD/USD. The plan above is shown for study.
        </p>
      )}
      {signal.direction !== "WAIT" && paperOrders && (
        <div className="space-y-2 rounded-md border border-zinc-700 bg-zinc-900/70 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="field-label">CURRENT TIINGO FX QUOTE</span>
              {quote ? (
                <p className="micro-disclaimer" role="status">
                  {quoteIsFresh ? "Fresh" : "Unavailable or stale"} · Bid{" "}
                  {formatPrice(signal.pair, quote.bid)} / Ask{" "}
                  {formatPrice(signal.pair, quote.ask)} ·{" "}
                  {new Date(quote.quoteTimestamp).toLocaleTimeString("en-GB")}
                </p>
              ) : (
                <p className="micro-disclaimer" role="status">
                  {quoteLoading ? "Fetching current quote…" : quoteError || "No current quote available."}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={quoteLoading}
              onClick={() => void refreshQuote()}
            >
              {quoteLoading ? "Refreshing…" : "Refresh quote"}
            </Button>
          </div>
          {quoteError && (
            <p className="micro-disclaimer red" role="alert">{quoteError}</p>
          )}
          <label className="field-label" htmlFor="actual-mt5-entry">
            MANUAL ENTRY PRICE (METATRADER)
          </label>
          <Input
            id="actual-mt5-entry"
            type="number"
            min="0"
            step={String(10 ** -(getInstrument(signal.pair)?.priceDecimals ?? 5))}
            placeholder={
              quote
                ? formatPrice(signal.pair, signal.direction === "BUY" ? quote.ask : quote.bid)
                : formatPrice(signal.pair, signal.entry)
            }
            value={actualEntryInput}
            onChange={(event) => setActualEntryInput(event.target.value)}
            aria-describedby="actual-entry-help actual-entry-validation"
          />
          <p id="actual-entry-help" className="micro-disclaimer">
            The field starts at the current ask for a buy or the bid for a sell. Check the price in your trading platform and change it if it differs. {BRAND_NAME} checks that price against the setup zone, stop, target and 1.5R minimum; it only fills in a paper order.
          </p>
          {actualEntryInput && (
            <p
              id="actual-entry-validation"
              className={`micro-disclaimer ${entryValidation?.valid ? "green" : "red"}`}
              role="status"
            >
              {entryValidation?.reason}
              {entryValidation?.valid && entryValidation.rewardRisk != null
                ? ` Current reward-to-risk: 1:${entryValidation.rewardRisk.toFixed(2)}.`
                : ""}
            </p>
          )}
        </div>
      )}
      <p className="micro-disclaimer">
        {signal.dataFreshness?.status === "STALE"
          ? "Daily or entry-timeframe strategy data is stale. Refresh it before validating the setup."
          : `A BUY or SELL shows a directional setup from Daily and ${signal.timeframe} data, not an automatic entry. The plan is valid for the next ${signal.timeframe === "H4" ? "four hours" : "hour"} (WAT). Fresh 15-minute data can monitor the entry zone; if that feed is stale, monitoring is unavailable, but the plan remains visible. Loading a paper order still requires a current quote, an entry price inside the planned zone, and at least 1.5R at that price. Check the price in your trading platform. If the plan expires or has been invalidated, do not use it.`}
      </p>
      {(aiReviews || signal.aiAnalysis) && <div className="ai-explanation">
        <div className="ai-explanation-title">
          <BrainCircuit size={14} /> {signal.aiAnalysis ? "OPENAI INDEPENDENT REVIEW" : "AI REVIEW NOT REQUESTED"}
        </div>
        <p>{signal.aiAnalysis?.summary ?? "AI does not run automatically. Use the AI Analysis button on this signal card to request a candle review."}</p>
        {signal.aiAnalysis && (
          <>
            <div className="score-row">
              <span className="confidence-badge a">{signal.aiAnalysis.verdict}</span>
              <span className="muted tiny">
                Explanation only · outcomes are logged to measure this verdict against rule results
              </span>
            </div>
          </>
        )}
      </div>}
      <div className="rationale-list">
        {signal.rationale.map((reason) => (
          <div key={reason} className="rationale-item">
            <span className="dot" />
            <span>{reason}</span>
          </div>
        ))}
      </div>
      {signal.aiAnalysis?.reasons && signal.aiAnalysis.reasons.length > 0 && (
        <div className="rationale-list">
          <strong className="muted tiny">MODEL REVIEW REASONS</strong>
          {signal.aiAnalysis.reasons.map((reason) => (
            <div key={reason} className="rationale-item">
              <span className="dot" />
              <span>{reason}</span>
            </div>
          ))}
        </div>
      )}
      {signal.aiAnalysis?.riskFlags && signal.aiAnalysis.riskFlags.length > 0 && (
        <div className="notice-box">
          <AlertTriangle size={17} />
          <p>
            <strong>AI risk flags</strong>
            <br />
            {signal.aiAnalysis.riskFlags.join(" ")}
          </p>
        </div>
      )}
      {"aiDisagreement" in signal && Boolean(signal.aiDisagreement) && (
        <div className="notice-box" style={{ borderColor: "#8a653d" }}>
          <AlertTriangle size={17} />
          <p>
            <strong>AI disagreement</strong>
            <br />
            The strategy engine and the AI review are not aligned. Treat the setup as monitor-only until the setup confirms.
          </p>
        </div>
      )}
      <div className="notice-box">
        <AlertTriangle size={17} />
        <p>
          This rule-based candidate is computed from historical candles, not a
          forecast or verified probability. Review risk and data freshness.
        </p>
      </div>
      <div className="modal-actions">
        <Button variant="secondary" className="w-full sm:w-auto" onClick={onReject}>
          Reject
        </Button>
        <Button
          variant="default"
          className="w-full bg-brand-300 text-zinc-950 hover:bg-brand-200 sm:w-auto"
          disabled={!canLoadPaperOrder}
          onClick={() => {
            if (quote) onAccept(actualEntry, quote.quoteTimestamp);
          }}
        >
          {signal.direction === "WAIT"
            ? "Await setup"
            : !paperOrders
              ? "Paper orders: FX majors only"
            : signal.dataFreshness?.status !== "FRESH"
              ? "Strategy data stale"
              : !entryWindowValid || signal.entryStatus === "EXPIRED"
                ? "Plan not in active window"
                : signal.entryStatus === "MISSED" || signal.entryStatus === "INVALIDATED"
                  ? "Setup invalidated"
                  : quoteLoading
                    ? "Loading the current price"
                    : !quoteIsFresh
                      ? "Refresh current quote"
                      : !entryValidation?.valid
                        ? "Review entry price"
                        : "Validate quote & load paper order"}{" "}
          <ChevronRight size={15} />
        </Button>
      </div>
    </div>
  );
}
