import { explainTrade, type TradeToExplain } from "@trademind/shared/strategy-runner/explain-trade";

/** Plain-words reasons a closed trade lost (or confirmation that a win was the strategy working). */
export function TradeExplanation({ trade }: { trade: TradeToExplain }) {
  const lines = explainTrade(trade);
  return (
    <div className="mt-2 rounded-md border border-zinc-800 bg-zinc-950/60 p-3" aria-label="Why this trade ended as it did">
      <p className="text-[11px] font-medium text-zinc-200">{trade.pnl < 0 ? "Why did this lose?" : "About this trade"}</p>
      <ul className="mt-1.5 space-y-1.5">
        {lines.map((line, index) => (
          <li key={index} className={`text-[11px] leading-4 ${line.kind === "note" ? "text-zinc-500" : "text-zinc-300"}`}>{line.text}</li>
        ))}
      </ul>
    </div>
  );
}
