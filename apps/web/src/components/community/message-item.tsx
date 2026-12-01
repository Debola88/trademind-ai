"use client";

import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Copy, CornerUpLeft, Flag, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { messageParts } from "@trademind/shared/community/rules";
import type { MessageView, StrategyAttachment, TradeAttachment } from "@/lib/client/community-api";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { price, ratio, signedR } from "@/lib/client/format";
import { cn } from "../ui/button";

function StrategyCard({ attachment, onCopy, copying }: { attachment: StrategyAttachment; onCopy?: () => void; copying?: boolean }) {
  const test = attachment.test;
  return (
    <div className="mt-1.5 max-w-120 rounded-lg border border-zinc-700 bg-zinc-950/60 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[12px] font-medium text-zinc-100">{attachment.name}</p>
          <p className="text-[10px] text-zinc-500">{attachment.entryTimeframe} strategy</p>
        </div>
        {onCopy && (
          <button type="button" onClick={onCopy} disabled={copying} className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:border-zinc-500 disabled:opacity-50">
            <Copy size={11} aria-hidden="true" /> {copying ? "Copying…" : "Copy to my strategies"}
          </button>
        )}
      </div>
      {test ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-zinc-300 tabular-nums">
          <span>{test.tradeCount ?? 0} trades</span>
          <span>{signedR(test.avgR)} avg</span>
          <span>PF {ratio(test.profitFactor)}</span>
          <span className="font-sans text-[10px] text-zinc-500">
            {test.gatePassed ? "Passed the go-live check" : "Did not pass the go-live check"} · tested on CorraTrade
          </span>
        </div>
      ) : (
        <p className="mt-2 text-[10px] text-zinc-500">Not tested yet.</p>
      )}
    </div>
  );
}

/** A trade someone chose to share: prices and the result in R, never amounts. */
function TradeShareCard({ attachment }: { attachment: TradeAttachment }) {
  const decimals = getInstrument(attachment.symbol)?.priceDecimals ?? 5;
  const long = attachment.side === "long";
  return (
    <div className="mt-1.5 max-w-120 rounded-lg border border-zinc-700 bg-zinc-950/60 p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-[12.5px] font-medium text-zinc-100">{attachment.symbol}</span>
          <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold", long ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300")}>{long ? "▲ Long" : "▼ Short"}</span>
        </p>
        <span className="shrink-0 text-[10px] text-zinc-500">{attachment.source === "paper" ? "Paper trade" : "Broker trade"} · {attachment.status === "closed" ? "closed" : "open"}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-zinc-300">
        <span>Entry {price(attachment.entry, decimals)}</span>
        {attachment.exit !== null && <span>Exit {price(attachment.exit, decimals)}</span>}
        <span className="text-zinc-500">Stop {price(attachment.stop, decimals)}</span>
        {attachment.target !== null && <span className="text-zinc-500">Target {price(attachment.target, decimals)}</span>}
        {attachment.r !== null && <span className={cn("font-semibold", attachment.r >= 0 ? "text-emerald-300" : "text-rose-300")}>{signedR(attachment.r)}</span>}
      </div>
      {attachment.strategyName && <p className="mt-1.5 text-[10px] text-zinc-500">From the strategy “{attachment.strategyName}”</p>}
    </div>
  );
}

type Props = {
  message: MessageView;
  grouped: boolean;
  replyPreview: MessageView | null;
  onReply: () => void;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => void;
  onReport: () => void;
  onCopy: () => Promise<void>;
  onOpenProfile: (username: string) => void;
  canModerate: boolean;
};

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** One message: author line (unless grouped with the previous), body with mentions, attachment and actions. */
export function MessageItem({ message, grouped, replyPreview, onReply, onEdit, onDelete, onReport, onCopy, onOpenProfile, canModerate }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body);
  const [copying, setCopying] = useState(false);

  if (message.deleted) {
    return <p className={cn("px-4 text-[11px] italic text-zinc-600", grouped ? "py-0.5" : "pt-2 pb-0.5")}>Message deleted</p>;
  }

  const attachment = message.attachment as StrategyAttachment | TradeAttachment | null;

  return (
    <article className={cn("group relative px-4 hover:bg-zinc-900/40", grouped ? "py-0.5" : "pt-2.5 pb-0.5")} aria-label={`Message from ${message.author.username}`}>
      {replyPreview && (
        <p className="mb-0.5 flex items-center gap-1 truncate text-[10px] text-zinc-500">
          <CornerUpLeft size={10} aria-hidden="true" />@{replyPreview.author.username}: {replyPreview.deleted ? "deleted message" : replyPreview.body.slice(0, 80)}
        </p>
      )}
      {!grouped && (
        <p className="flex items-baseline gap-2">
          <button type="button" onClick={() => onOpenProfile(message.author.username)} className="text-[12px] font-medium text-zinc-100 hover:underline">
            {message.author.displayName ?? message.author.username}
          </button>
          <span className="font-mono text-[10px] text-zinc-500">@{message.author.username}</span>
          <time dateTime={message.createdAt} className="text-[10px] text-zinc-600">{time(message.createdAt)}</time>
        </p>
      )}
      {editing ? (
        <form
          className="mt-1"
          onSubmit={(event) => {
            event.preventDefault();
            void onEdit(draft.trim()).then(() => setEditing(false));
          }}
        >
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 text-[13px] text-zinc-100" rows={2} />
          <div className="mt-1 flex gap-2 text-[11px]">
            <button type="submit" className="text-brand-300 hover:underline">Save</button>
            <button type="button" onClick={() => setEditing(false)} className="text-zinc-400 hover:underline">Cancel</button>
          </div>
        </form>
      ) : (
        message.body && (
          <p className="whitespace-pre-wrap break-words text-[13px] leading-5 text-zinc-200">
            {messageParts(message.body).map((part, index) =>
              part.type === "mention" ? (
                <button key={index} type="button" onClick={() => onOpenProfile(part.value)} className="rounded bg-brand-300/10 px-0.5 font-medium text-brand-200 hover:underline">@{part.value}</button>
              ) : (
                <span key={index}>{part.value}</span>
              ),
            )}
            {message.editedAt && <span className="ml-1 text-[10px] text-zinc-600">(edited)</span>}
          </p>
        )
      )}
      {attachment?.type === "strategy" && (
        <StrategyCard attachment={attachment} copying={copying} onCopy={message.mine ? undefined : () => { setCopying(true); void onCopy().finally(() => setCopying(false)); }} />
      )}
      {attachment?.type === "trade" && <TradeShareCard attachment={attachment} />}

      <div className="absolute -top-3 right-3 hidden rounded-md border border-zinc-700 bg-zinc-950 shadow-lg group-hover:flex group-focus-within:flex">
        <button type="button" onClick={onReply} className="p-1.5 text-zinc-400 hover:text-zinc-100" aria-label="Reply"><CornerUpLeft size={13} /></button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger className="p-1.5 text-zinc-400 hover:text-zinc-100" aria-label="More actions"><MoreHorizontal size={13} /></DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" className="z-50 min-w-36 rounded-md border border-zinc-700 bg-[#0d0f13] p-1 text-[12px] shadow-xl">
              {message.mine && !attachment && (
                <DropdownMenu.Item onSelect={() => { setDraft(message.body); setEditing(true); }} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-zinc-200 outline-none data-[highlighted]:bg-zinc-800">
                  <Pencil size={12} /> Edit
                </DropdownMenu.Item>
              )}
              {(message.mine || canModerate) && (
                <DropdownMenu.Item onSelect={onDelete} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-rose-200 outline-none data-[highlighted]:bg-zinc-800">
                  <Trash2 size={12} /> Delete
                </DropdownMenu.Item>
              )}
              {!message.mine && (
                <DropdownMenu.Item onSelect={onReport} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-zinc-200 outline-none data-[highlighted]:bg-zinc-800">
                  <Flag size={12} /> Report
                </DropdownMenu.Item>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </article>
  );
}
