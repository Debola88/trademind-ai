"use client";

import { useState } from "react";
import { Copy, CornerUpLeft, Flag, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { messageParts } from "@trademind/shared/community/rules";
import type { MessageView, StrategyAttachment, TradeAttachment } from "@/lib/client/community-api";
import { getInstrument } from "@trademind/shared/instruments/registry";
import { price, ratio, signedR } from "@/lib/client/format";
import { cn } from "../ui/button";
import { ActionMenu } from "../ui/action-menu";

function StrategyCard({ attachment, onCopy, copying }: { attachment: StrategyAttachment; onCopy?: () => void; copying?: boolean }) {
  const test = attachment.test;
  return (
    <div className="mt-1.5 max-w-120 rounded-lg border border-zinc-700 bg-zinc-950/60 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[12px] font-medium text-zinc-100">{attachment.name}</p>
          <p className="text-[10px] text-zinc-500">{attachment.entryTimeframe} strategy</p>
        </div>
        {attachment.proOnly ? (
          <a href="/billing" className="shrink-0 rounded border border-brand-300/40 px-2 py-1 text-[11px] font-semibold text-brand-300 hover:bg-brand-300/10">
            PRO · Upgrade to copy
          </a>
        ) : onCopy && (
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
            {test.gatePassed ? "Passed the go-live check" : "Did not pass the go-live check"} ·{" "}
            {test.verified ? (
              <span className="text-emerald-300/90" title="CorraTrade ran this test again on its own servers when it was shared; these are its numbers.">verified by CorraTrade</span>
            ) : (
              <span className="text-amber-200/90" title="Shared before CorraTrade checked results itself. Copy the strategy and test it yourself.">reported by the author, not verified</span>
            )}
          </span>
        </div>
      ) : (
        <p className="mt-2 text-[10px] text-zinc-500">
          {attachment.testStatus === "unchecked" ? "Results could not be verified when it was shared. Copy it and test it yourself." : "Not tested yet."}
        </p>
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
  /** Moderators in public channels: pin or unpin. Absent where pinning is not possible. */
  onTogglePin?: () => void;
  pinned?: boolean;
};

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** One message: author line (unless grouped with the previous), body with mentions, attachment and actions. */
export function MessageItem({ message, grouped, replyPreview, onReply, onEdit, onDelete, onReport, onCopy, onOpenProfile, canModerate, onTogglePin, pinned = false }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.body);
  const [copying, setCopying] = useState(false);

  // Deleted messages are not sent to the page; this only guards against an old cached one.
  if (message.deleted) return null;

  const attachment = message.attachment as StrategyAttachment | TradeAttachment | null;

  return (
    <article className={cn("group relative px-4 hover:bg-zinc-900/40", grouped ? "py-0.5" : "pt-2.5 pb-0.5")} aria-label={`Message from ${message.author.username}`}>
      {replyPreview && (
        <p className="mb-0.5 flex items-center gap-1 truncate text-[10px] text-zinc-500">
          <CornerUpLeft size={10} aria-hidden="true" />@{replyPreview.author.username}: {replyPreview.body.slice(0, 80)}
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

      <div className="absolute -top-3 right-3 hidden rounded-md border border-zinc-700 bg-zinc-950 shadow-lg group-hover:flex group-focus-within:flex has-[[data-state=open]]:flex">
        <button type="button" onClick={onReply} className="p-1.5 text-zinc-400 hover:text-zinc-100" aria-label="Reply"><CornerUpLeft size={13} /></button>
        <ActionMenu
          label="More actions"
          iconOnly
          triggerClassName="h-7 w-7 rounded-md"
          groups={[
            [
              ...(message.mine && !attachment ? [{ label: "Edit", icon: Pencil, onSelect: () => { setDraft(message.body); setEditing(true); } }] : []),
              ...(!message.mine ? [{ label: "Report", description: "Send it to the moderators", icon: Flag, onSelect: onReport }] : []),
              ...(onTogglePin ? [{ label: pinned ? "Unpin" : "Pin to the channel", description: pinned ? undefined : "Shown above the messages for everyone", icon: pinned ? PinOff : Pin, onSelect: onTogglePin }] : []),
            ],
            message.mine || canModerate ? [{ label: "Delete", icon: Trash2, tone: "danger" as const, onSelect: onDelete }] : [],
          ]}
        />
      </div>
    </article>
  );
}
