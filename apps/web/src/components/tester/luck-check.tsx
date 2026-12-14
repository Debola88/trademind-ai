"use client";

import { useEffect, useMemo, useState } from "react";
import { luckCheck } from "@trademind/shared/tester/luck-check";
import { PanelTitle } from "../pages/shared";

/**
 * Could the result be luck, given how many variations were tried? Uses the
 * number of variations of this saved strategy that have a finished test.
 */
export function LuckCheck({ pooled, strategyId }: { pooled: { trades: number; avgR: number | null; stdR: number | null }; strategyId: string | null }) {
  const [tries, setTries] = useState(1);
  useEffect(() => {
    if (!strategyId) return;
    let cancelled = false;
    const load = () =>
      fetch(`/api/tester/tries?strategy=${encodeURIComponent(strategyId)}`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { tries: number } | null) => {
          if (!cancelled && body) setTries(body.tries);
        })
        .catch(() => {});
    void load();
    // The test that just finished is recorded a moment after its result is shown; count it too.
    const later = setTimeout(() => void load(), 3000);
    return () => {
      cancelled = true;
      clearTimeout(later);
    };
  }, [strategyId, pooled.trades, pooled.avgR]);
  const check = useMemo(() => luckCheck({ avgR: pooled.avgR, stdR: pooled.stdR, trades: pooled.trades, tries }), [pooled, tries]);
  if (!check) return null;
  const odds = (value: number) => (value < 0.01 ? "under 1%" : `${Math.round(value * 100)}%`);
  const text =
    check.verdict === "no_edge"
      ? "The average trade is not above zero, so there is no edge to explain."
      : check.verdict === "holds"
        ? `Even allowing for ${check.tries} ${check.tries === 1 ? "try" : "tries"}, a result this good would happen by luck alone about ${odds(check.pAdjusted)} of the time. It holds up on this check.`
        : `With ${check.tries} ${check.tries === 1 ? "try" : "tries"}, a result this good would happen by luck alone up to ${odds(check.pAdjusted)} of the time. It could be luck. Treat it as a lead and forward test it before trusting it.`;
  return (
    <section className="panel" aria-label="Could this be luck">
      <PanelTitle title="Could this be luck?" subtitle={`You have tested ${tries} ${tries === 1 ? "variation" : "variations"} of this strategy. The more you try, the likelier one looks good by chance.`} />
      <p className="mt-2 text-[12px] leading-5 text-zinc-300">{text}</p>
      <p className="mt-2 text-[11px] leading-4 text-zinc-500">
        A cautious upper bound: variations share most rules, so the real chance is lower, but a strategy never saved is counted as one try.
      </p>
    </section>
  );
}
