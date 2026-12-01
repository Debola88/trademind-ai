"use client";

import * as Popover from "@radix-ui/react-popover";
import { Info } from "lucide-react";
import type { MarketView } from "@/lib/client/use-markets";
import { contractLabel, percentPerYear, pointName, pointValueLabel, tradingHoursLines } from "./market-format";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-t border-zinc-800 py-1.5 first:border-t-0">
      <dt className="text-zinc-400">{label}</dt>
      <dd className="text-right font-mono text-zinc-100 tabular-nums">{value}</dd>
    </div>
  );
}

/** The contract specification behind a market, in a small popover. */
export function MarketDetails({ market }: { market: MarketView }) {
  const point = pointName(market);
  return (
    <Popover.Root>
      <Popover.Trigger
        className="grid h-7 w-7 place-items-center rounded text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        aria-label={`Contract details for ${market.symbol}`}
      >
        <Info size={14} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="left"
          align="start"
          sideOffset={6}
          className="z-50 w-72 rounded-lg border border-zinc-700 bg-[#0d0f13] p-3 text-[11px] shadow-xl shadow-black/40 focus:outline-none"
        >
          <p className="font-mono text-xs font-medium text-zinc-100">{market.symbol}</p>
          <p className="mb-2 text-zinc-400">{market.name}</p>
          <dl>
            <Row label="One lot" value={contractLabel(market)} />
            <Row label={`One ${point}`} value={String(market.pipSize)} />
            <Row label={`Value per ${point}, 1 lot`} value={pointValueLabel(market)} />
            <Row label="Smallest size" value={`${market.minLots} lot${market.minLots === 1 ? "" : "s"}`} />
            <Row label="Max leverage (retail)" value={`1:${market.maxLeverageRetail}`} />
            <Row label="Typical spread" value={`${market.defaultCosts.spreadPoints} ${point}s`} />
            <Row label="Financing, long" value={percentPerYear(market.financing.longRateBps)} />
            <Row label="Financing, short" value={percentPerYear(market.financing.shortRateBps)} />
          </dl>
          <div className="mt-2 border-t border-zinc-800 pt-2 text-zinc-400">
            {tradingHoursLines(market).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          {market.limitations.length > 0 && (
            <p className="mt-2 border-t border-zinc-800 pt-2 text-amber-200/90">{market.limitations.join(" ")}</p>
          )}
          <p className="mt-2 text-[10px] leading-4 text-zinc-500">
            Costs and financing are typical figures used in backtests. Your broker&apos;s own rates apply when trading.
          </p>
          <Popover.Arrow className="fill-zinc-700" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
