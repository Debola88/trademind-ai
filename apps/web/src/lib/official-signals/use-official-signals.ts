"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AiSignalAnalysis, AiSignalRequest } from "@trademind/shared/ai-signal-analysis";
import type { Signal } from "@trademind/shared/trademind-types";
import { isAiSignalAnalysis } from "@/lib/client/response-guards";
import { noteServerTime } from "@/lib/server-clock";
import type { OfficialStrategyMode } from "./build-signal";

const REFRESH_MS = 10 * 60 * 1000;

const errorFrom = (payload: unknown, fallback: string) =>
  payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error : fallback;

type OfficialSignals = { signals: Signal[]; requests: Record<string, AiSignalRequest>; error: string | null; serverTime: string };

/** The official signals, built on the server from stored candles (see official-signals-flows.ts). */
async function loadOfficialSignals(strategyMode: OfficialStrategyMode, maxStopAtrH1: number, maxStopAtrH4: number): Promise<OfficialSignals> {
  const query = new URLSearchParams({ strategy: strategyMode, h1: String(maxStopAtrH1), h4: String(maxStopAtrH4) });
  const response = await fetch(`/api/signals/official?${query}`, { cache: "no-store" });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== "object" || !("signals" in payload)) {
    throw new Error(errorFrom(payload, "Signals could not be loaded. Try again in a moment."));
  }
  return payload as OfficialSignals;
}

async function fetchAiSignalAnalysis(request: AiSignalRequest): Promise<AiSignalAnalysis> {
  try {
    const response = await fetch("/api/ai/signal-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      cache: "no-store",
    });
    const payload: unknown = await response.json();
    if (!response.ok) throw new Error(errorFrom(payload, "OpenAI signal review is unavailable."));
    if (!isAiSignalAnalysis(payload)) throw new Error("OpenAI returned an incomplete signal review.");
    return payload;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "OpenAI signal review failed.");
  }
}

/**
 * The official strategies' signals for the four FX pairs, built on the server
 * and refreshed every ten minutes while `enabled`. Turning it off and on again (moving
 * between pages) keeps the signals and waits for the next refresh that is due. Signals are logged for outcome
 * tracking by the server forward test (/api/paper-trades/auto), never from
 * the browser, so the track record cannot depend on who has the page open.
 */
export function useOfficialSignals({
  enabled,
  strategyMode,
  maxStopAtrByTimeframe,
}: {
  enabled: boolean;
  strategyMode: OfficialStrategyMode;
  maxStopAtrByTimeframe: { H1: number; H4: number };
}) {
  const [signals, setSignals] = useState<Signal[]>([]);
  const [aiRequests, setAiRequests] = useState<Record<string, AiSignalRequest>>({});
  const [analyzing, setAnalyzing] = useState<Record<string, boolean>>({});
  const [analysisErrors, setAnalysisErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { H1: maxStopAtrH1, H4: maxStopAtrH4 } = maxStopAtrByTimeframe;
  // When the current signals were built, and for which settings: coming back
  // to a page that shows them reuses them until the next refresh is due.
  const lastLoad = useRef<{ settings: string; at: number } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const settings = `${strategyMode}|${maxStopAtrH1}|${maxStopAtrH4}`;
    async function refresh() {
      try {
        const result = await loadOfficialSignals(strategyMode, maxStopAtrH1, maxStopAtrH4);
        if (!active) return;
        noteServerTime(result.serverTime);
        setSignals(result.signals);
        setAiRequests(result.requests);
        setAnalysisErrors({});
        setError(result.error);
        // Only a successful load counts: a failed one is retried on the next visit.
        lastLoad.current = { settings, at: Date.now() };
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Signals could not be loaded.");
      }
      setLoading(false);
    }
    const previous = lastLoad.current;
    const dueInMs = previous?.settings === settings ? Math.max(0, REFRESH_MS - (Date.now() - previous.at)) : 0;
    let interval: number | undefined;
    const first = window.setTimeout(() => {
      void refresh();
      interval = window.setInterval(() => void refresh(), REFRESH_MS);
    }, dueInMs);
    return () => {
      active = false;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [enabled, strategyMode, maxStopAtrH1, maxStopAtrH4]);

  /** Asks the AI to review one signal. Returns the review, or null when it failed (see analysisErrors). */
  const requestAiAnalysis = useCallback(
    async (signal: Signal): Promise<AiSignalAnalysis | null> => {
      const request = aiRequests[signal.pair];
      if (!request) {
        setAnalysisErrors((current) => ({ ...current, [signal.pair]: "Refresh the signal data before requesting an AI review." }));
        return null;
      }
      setAnalyzing((current) => ({ ...current, [signal.pair]: true }));
      setAnalysisErrors((current) => ({ ...current, [signal.pair]: "" }));
      try {
        const analysis = await fetchAiSignalAnalysis(request);
        setSignals((current) => current.map((item) => (item.pair === signal.pair ? { ...item, aiAnalysis: analysis } : item)));
        return analysis;
      } catch (cause) {
        setAnalysisErrors((current) => ({ ...current, [signal.pair]: cause instanceof Error ? cause.message : "OpenAI signal review failed." }));
        return null;
      } finally {
        setAnalyzing((current) => ({ ...current, [signal.pair]: false }));
      }
    },
    [aiRequests],
  );

  /** Clears the list while signals for a different strategy load. */
  const reset = useCallback(() => {
    setSignals([]);
    setError(null);
    setLoading(true);
  }, []);

  const remove = useCallback((signal: Signal) => setSignals((current) => current.filter((item) => item !== signal)), []);

  return { signals, loading, error, analyzing, analysisErrors, requestAiAnalysis, reset, remove };
}
