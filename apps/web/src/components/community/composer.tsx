"use client";

import { useEffect, useRef, useState } from "react";
import { CandlestickChart, Layers, Send, X } from "lucide-react";
import { MAX_MESSAGE_LENGTH } from "@trademind/shared/community/rules";
import { communityApi, type MessageView, type ShareableTrade, type TradeRef } from "@/lib/client/community-api";
import { signedR } from "@/lib/client/format";
import { testerApi, type SavedStrategy } from "@/lib/tester/api";
import { cn } from "../ui/button";

type Props = {
  disabled: string | null;
  placeholder: string;
  replyTo: MessageView | null;
  onCancelReply: () => void;
  onSend: (input: { body: string; shareStrategyId?: string; shareTrade?: TradeRef }) => Promise<void>;
};

type Attachment = { kind: "strategy"; strategy: SavedStrategy } | { kind: "trade"; trade: ShareableTrade };

const tradeLabel = (trade: ShareableTrade) =>
  `${trade.symbol} ${trade.side === "long" ? "long" : "short"} · ${trade.source === "paper" ? "paper" : "broker"} · ${trade.status === "closed" ? (trade.r === null ? "closed" : signedR(trade.r)) : "open"}`;

/** The message box: Enter sends, Shift+Enter adds a line, and a strategy or a trade can be attached. */
export function Composer({ disabled, placeholder, replyTo, onCancelReply, onSend }: Props) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState<"strategy" | "trade" | null>(null);
  const [strategies, setStrategies] = useState<SavedStrategy[] | null>(null);
  const [trades, setTrades] = useState<ShareableTrade[] | null>(null);
  const [share, setShare] = useState<Attachment | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    if (picking === "strategy" && !strategies) testerApi.listStrategies().then((result) => setStrategies(result.strategies)).catch(() => setStrategies([]));
    if (picking === "trade" && !trades) communityApi.trades().then((result) => setTrades(result.trades)).catch(() => setTrades([]));
  }, [picking, strategies, trades]);

  async function send() {
    if (busy || (!body.trim() && !share)) return;
    setBusy(true);
    setError("");
    try {
      await onSend({
        body: body.trim(),
        shareStrategyId: share?.kind === "strategy" ? share.strategy.id : undefined,
        shareTrade: share?.kind === "trade" ? { source: share.trade.source, id: share.trade.id } : undefined,
      });
      setBody("");
      setShare(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  if (disabled) return <p className="border-t border-zinc-800 px-4 py-3 text-[11px] text-zinc-500">{disabled}</p>;

  return (
    <div className="border-t border-zinc-800 p-3">
      {replyTo && (
        <p className="mb-2 flex items-center justify-between gap-2 rounded bg-zinc-900 px-2 py-1 text-[11px] text-zinc-400">
          <span className="truncate">Replying to @{replyTo.author.username}: {replyTo.body.slice(0, 80)}</span>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="text-zinc-500 hover:text-zinc-200"><X size={12} /></button>
        </p>
      )}
      {share && (
        <p className="mb-2 flex items-center justify-between gap-2 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300">
          <span className="truncate">
            {share.kind === "strategy"
              ? busy
                ? `Checking “${share.strategy.name}”: CorraTrade is running its latest test again to verify the results…`
                : `Sharing “${share.strategy.name}” with its latest test results, verified by CorraTrade`
              : `Sharing your ${tradeLabel(share.trade)} trade (prices and result in R only, no amounts)`}
          </span>
          <button type="button" onClick={() => setShare(null)} aria-label="Remove attachment" className="text-zinc-500 hover:text-zinc-200"><X size={12} /></button>
        </p>
      )}
      {picking === "strategy" && (
        <div className="mb-2 max-h-40 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-950 p-1">
          {strategies === null && <p className="p-2 text-[11px] text-zinc-500">Loading…</p>}
          {strategies?.length === 0 && <p className="p-2 text-[11px] text-zinc-500">You have no saved strategies to share.</p>}
          {strategies?.map((strategy) => (
            <button key={strategy.id} type="button" onClick={() => { setShare({ kind: "strategy", strategy }); setPicking(null); }} className="block w-full rounded px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-zinc-800">
              {strategy.name}
            </button>
          ))}
        </div>
      )}
      {picking === "trade" && (
        <div className="mb-2 max-h-40 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-950 p-1">
          {trades === null && <p className="p-2 text-[11px] text-zinc-500">Loading…</p>}
          {trades?.length === 0 && <p className="p-2 text-[11px] text-zinc-500">You have no trades to share yet.</p>}
          {trades?.map((trade) => (
            <button key={`${trade.source}:${trade.id}`} type="button" onClick={() => { setShare({ kind: "trade", trade }); setPicking(null); }} className="block w-full rounded px-2 py-1.5 text-left font-mono text-[12px] text-zinc-200 hover:bg-zinc-800">
              {tradeLabel(trade)}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2 rounded-lg border border-zinc-700 bg-zinc-950/70 px-2 py-1.5 focus-within:border-zinc-500">
        <button type="button" onClick={() => setPicking((value) => (value === "strategy" ? null : "strategy"))} aria-label="Share a strategy" aria-expanded={picking === "strategy"} className={cn("mb-1 p-1 text-zinc-500 hover:text-zinc-200", picking === "strategy" && "text-brand-300")}>
          <Layers size={15} />
        </button>
        <button type="button" onClick={() => setPicking((value) => (value === "trade" ? null : "trade"))} aria-label="Share a trade" aria-expanded={picking === "trade"} className={cn("mb-1 p-1 text-zinc-500 hover:text-zinc-200", picking === "trade" && "text-brand-300")}>
          <CandlestickChart size={15} />
        </button>
        <textarea
          ref={input}
          value={body}
          onChange={(event) => setBody(event.target.value.slice(0, MAX_MESSAGE_LENGTH))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          rows={1}
          placeholder={placeholder}
          aria-label="Message"
          className="max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1 text-[13px] leading-5 text-zinc-100 outline-none placeholder:text-zinc-600"
        />
        <button type="button" onClick={() => void send()} disabled={busy || (!body.trim() && !share)} aria-label="Send" className="mb-1 p-1 text-brand-300 disabled:text-zinc-600">
          <Send size={15} />
        </button>
      </div>
      {error && <p className="mt-1.5 text-[11px] text-rose-300" role="alert">{error}</p>}
      <p className="mt-1 text-[10px] text-zinc-600">Enter to send · Shift+Enter for a new line · mention someone with @username</p>
    </div>
  );
}
