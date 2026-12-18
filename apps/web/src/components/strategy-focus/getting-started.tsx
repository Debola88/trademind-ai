"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { strategiesApi, type StrategiesOverview } from "@/lib/client/strategies-api";
import { cn } from "@/components/ui/button";

// The Overview's first card until the user has a strategy running: the three
// steps from an idea to a live forward test, ticked off as they are done, with
// the next one highlighted.

type Step = { title: string; body: string; done: boolean; href: string; action: string };

function stepsFor(overview: StrategiesOverview): Step[] {
  const strategies = overview.strategies;
  const tested = strategies.find((row) => row.latestTest !== null);
  const running = strategies.some((row) => row.deployment && row.deployment.status !== "stopped");
  return [
    {
      title: "Create your strategy",
      body: "Describe how you trade in words, answer six questions, or build it rule by rule. Choose the chart you trade: 15-minute, 1-hour, 4-hour or daily.",
      done: strategies.length > 0,
      href: "/strategies/new",
      action: "New strategy",
    },
    {
      title: "Test it on history",
      body: "See how the rules would have done on stored price history they were not shaped around, with spread, slippage and commission included.",
      done: Boolean(tested),
      // Their newest strategy, opened in the tester rather than the official default.
      href: strategies[0] ? `/tester?strategy=${strategies[0].id}` : "/tester",
      action: "Open the tester",
    },
    {
      title: "Forward test it live",
      body: "Run it on live prices in paper money. Its setups, trades and results then fill this page, Technical Signals and Positions.",
      done: running,
      href: tested ? `/strategies?run=${tested.id}` : "/strategies",
      action: "Start forward testing",
    },
  ];
}

export function GettingStarted() {
  // undefined while loading; null if it could not load (the card is then left out).
  const [overview, setOverview] = useState<StrategiesOverview | null | undefined>(undefined);

  useEffect(() => {
    strategiesApi.overview().then(setOverview, () => setOverview(null));
  }, []);

  // Hold its place while loading, so the page does not jump when it arrives.
  if (overview === undefined) return <div className="h-48 animate-pulse rounded-2xl bg-zinc-900/60" aria-label="Loading your progress" />;
  if (overview === null) return null;
  const steps = stepsFor(overview);
  if (steps[2].done) return null;
  const next = steps.findIndex((step) => !step.done);

  return (
    <section className="panel" aria-labelledby="get-started-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="get-started-title" className="text-[15px] font-semibold text-zinc-50">Get started</h2>
        <span className="font-mono text-[11px] text-zinc-500">{steps.filter((step) => step.done).length} of 3 done</span>
      </div>
      <p className="mt-1 text-[12px] text-zinc-400">
        Until one of your strategies is running, this page shows CorraTrade&apos;s official strategy as a reference.
      </p>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((step, index) => {
          const current = index === next;
          return (
            <li
              key={step.title}
              className={cn(
                "flex flex-col rounded-xl border p-3.5",
                current ? "border-brand-300/40 bg-brand-300/5" : "border-zinc-800 bg-zinc-950/40",
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                    step.done ? "bg-emerald-400/15 text-emerald-300" : current ? "bg-brand-300 text-zinc-950" : "bg-zinc-800 text-zinc-400",
                  )}
                  aria-hidden="true"
                >
                  {step.done ? <Check size={13} /> : index + 1}
                </span>
                <h3 className={cn("text-[13px] font-medium", step.done ? "text-zinc-400" : "text-zinc-100")}>
                  {step.title}
                  {step.done && <span className="sr-only"> (done)</span>}
                </h3>
              </div>
              <p className="mt-2 flex-1 text-[11.5px] leading-5 text-zinc-400">{step.body}</p>
              {!step.done && (
                <Link
                  href={step.href}
                  className={cn(
                    "mt-3 inline-flex h-8 w-fit items-center rounded-full px-3.5 text-[12px] font-medium",
                    current ? "bg-brand-300 text-zinc-950 hover:bg-brand-200" : "border border-zinc-700 text-zinc-300 hover:border-zinc-500",
                  )}
                >
                  {step.action}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
