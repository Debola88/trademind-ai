"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookOpenCheck, CheckCircle2, Info, Lock, PencilLine } from "lucide-react";
import { FOLLOWED_PLAN, LESSON_MAX, MOODS, TAGS, type JournalInsight, type Review } from "@trademind/shared/journal/journal";
import type { JournalTrade } from "@trademind/api/lib/journal/store";
import { apiCall } from "@/lib/client/http";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { PanelTitle, cx } from "../pages/shared";

type JournalData = { trades: JournalTrade[]; reviewed: number; closed: number; insights: JournalInsight[]; lockedInsights: number };
type Filter = "todo" | "reviewed" | "all";

const labelOf = (list: readonly { id: string; label: string }[], id: string) => list.find((item) => item.id === id)?.label ?? id;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const money = (value: number, currency: string) => `${value >= 0 ? "+" : "−"}${currency === "USD" ? "$" : `${currency} `}${Math.abs(value).toFixed(2)}`;
const rText = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}R`;

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        "rounded-full border px-2.5 py-1 text-[12px] transition-colors",
        active ? "border-brand-300 bg-brand-300/15 text-brand-200" : "border-zinc-700 text-zinc-300 hover:border-zinc-500",
      )}
    >
      {children}
    </button>
  );
}

/** The review form for one closed trade. */
function ReviewDialog({ trade, onClose, onSaved }: { trade: JournalTrade; onClose: () => void; onSaved: () => Promise<void> }) {
  const [followedPlan, setFollowedPlan] = useState<Review["followedPlan"]>(trade.review?.followedPlan ?? null);
  const [moods, setMoods] = useState<string[]>(trade.review?.moods ?? []);
  const [tags, setTags] = useState<string[]>(trade.review?.tags ?? []);
  const [lesson, setLesson] = useState(trade.review?.lesson ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = (list: string[], set: (next: string[]) => void, id: string) => set(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
  const empty = followedPlan === null && moods.length === 0 && tags.length === 0 && !lesson.trim();

  async function save() {
    setBusy(true);
    setError("");
    try {
      await apiCall("/api/journal", { method: "PUT", body: { kind: trade.kind, tradeId: trade.id, review: { followedPlan, moods, tags, lesson } } });
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The review could not be saved.");
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await apiCall(`/api/journal?${new URLSearchParams({ kind: trade.kind, tradeId: trade.id })}`, { method: "DELETE" });
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The review could not be removed.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-140">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Review: {trade.side === "Long" ? "Buy" : "Sell"} {trade.symbol}</DialogTitle>
          <DialogDescription className="text-[12px] text-zinc-400">
            {when(trade.closedAt)} · {money(trade.pnl, trade.currency)}
            {trade.r !== null ? ` · ${rText(trade.r)}` : ""}
            {trade.strategy ? ` · ${trade.strategy}` : trade.kind === "paper" ? " · manual paper trade" : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-3 space-y-4">
          <fieldset>
            <legend className="field-label">DID IT FOLLOW YOUR RULES?</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {FOLLOWED_PLAN.map((item) => (
                <Chip key={item.id} active={followedPlan === item.id} onClick={() => setFollowedPlan(followedPlan === item.id ? null : (item.id as Review["followedPlan"]))}>
                  {item.label}
                </Chip>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="field-label">HOW DID YOU FEEL?</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {MOODS.map((item) => <Chip key={item.id} active={moods.includes(item.id)} onClick={() => toggle(moods, setMoods, item.id)}>{item.label}</Chip>)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="field-label">WHAT HAPPENED?</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {TAGS.map((item) => <Chip key={item.id} active={tags.includes(item.id)} onClick={() => toggle(tags, setTags, item.id)}>{item.label}</Chip>)}
            </div>
          </fieldset>
          <label className="block">
            <span className="field-label">LESSON (OPTIONAL)</span>
            <textarea
              value={lesson}
              onChange={(event) => setLesson(event.target.value.slice(0, LESSON_MAX))}
              rows={3}
              placeholder="What would you do differently next time?"
              // 16px on phones so iOS does not zoom in.
              className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-[16px] text-zinc-100 sm:text-[13px]"
            />
            <span className="mt-0.5 block text-right text-[10px] text-zinc-500">{lesson.length}/{LESSON_MAX}</span>
          </label>
          {error && <p className="text-[12px] text-rose-300" role="alert">{error}</p>}
        </div>
        <DialogFooter className="mt-4 flex-wrap gap-2">
          {trade.review && <Button variant="ghost" size="sm" onClick={() => void remove()} disabled={busy}>Remove review</Button>}
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" onClick={() => void save()} disabled={busy || empty}>{busy ? "Saving…" : "Save review"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TONE_ICON = { warn: AlertTriangle, good: CheckCircle2, info: Info } as const;
const TONE_CLASS = { warn: "text-amber-400", good: "text-emerald-400", info: "text-sky-400" } as const;

/**
 * Trade journal: review each closed trade (rules followed, feelings, what
 * happened, the lesson) and see what the reviews say about your trading.
 */
export function TradeJournal() {
  const [data, setData] = useState<JournalData | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("todo");
  const [editing, setEditing] = useState<JournalTrade | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiCall<JournalData>("/api/journal"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The journal could not be loaded.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const trades = data?.trades ?? [];
    return filter === "todo" ? trades.filter((trade) => !trade.review) : filter === "reviewed" ? trades.filter((trade) => trade.review) : trades;
  }, [data, filter]);

  const toReview = data ? data.closed - data.reviewed : 0;

  return (
    <section className="panel" aria-label="Trade journal">
      <PanelTitle
        title="Trade journal"
        subtitle={data ? `${data.reviewed} of ${data.closed} closed trades reviewed. Review each one to see what helps and what hurts your results.` : "Review your closed trades to learn what helps and what hurts."}
        action={
          <div className="filter-pills" aria-label="Journal filter">
            {([["todo", `To review${toReview ? ` (${toReview})` : ""}`], ["reviewed", "Reviewed"], ["all", "All"]] as const).map(([value, label]) => (
              <Button
                key={value}
                variant="ghost"
                size="sm"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`h-auto rounded-sm px-2.25 py-1.5 text-[10px] ${filter === value ? "selected bg-zinc-800 text-brand-300" : "text-zinc-400"}`}
              >
                {label}
              </Button>
            ))}
          </div>
        }
      />
      {error && <p className="mt-2 text-[12px] text-rose-300" role="alert">{error}</p>}
      {!data && !error && <div className="mt-3 h-24 animate-pulse rounded-md bg-zinc-800/40" aria-label="Loading" />}

      {data && (data.insights.length > 0 || data.lockedInsights > 0) && (
        <div className="mt-3 rounded-lg border border-zinc-800 p-3">
          <p className="text-[12px] font-semibold text-zinc-200">What your reviews show</p>
          <ul className="mt-2 space-y-2">
            {data.insights.map((insight) => {
              const Icon = TONE_ICON[insight.tone];
              return (
                <li key={insight.id} className="flex items-start gap-2">
                  <Icon className={`mt-0.5 size-4 shrink-0 ${TONE_CLASS[insight.tone]}`} aria-hidden />
                  <span>
                    <span className="block text-[13px] text-zinc-100">{insight.title}</span>
                    <span className="block text-[12px] leading-5 text-zinc-400">{insight.detail}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {data.lockedInsights > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] text-zinc-300">
              <Lock className="size-3.5 text-brand-300" aria-hidden />
              {data.lockedInsights} more {data.lockedInsights === 1 ? "insight" : "insights"} from your journal with Pro.
              <Link href="/billing" className="font-semibold text-brand-300 hover:underline">Upgrade</Link>
            </p>
          )}
        </div>
      )}
      {data && data.reviewed > 0 && data.insights.length === 0 && data.lockedInsights === 0 && (
        <p className="mt-3 text-[12px] text-zinc-400">Insights appear once you have reviewed at least 5 trades in a group (for example 5 where you broke your rules) and their results differ from the rest.</p>
      )}

      {data && shown.length === 0 && (
        <div className="empty-state">
          <BookOpenCheck size={24} />
          <strong>{data.closed === 0 ? "No closed trades yet" : filter === "todo" ? (toReview > 0 ? "Your recent trades are all reviewed" : "Every closed trade is reviewed") : "No reviews yet"}</strong>
          <span>
            {data.closed === 0
              ? "Paper and broker trades appear here once they close."
              : filter === "todo"
                ? toReview > 0
                  ? `The journal lists your ${data.trades.length} most recent trades; ${toReview} older ${toReview === 1 ? "one is" : "ones are"} not listed here.`
                  : "Nice work. New trades appear here as they close."
                : "Pick a trade under To review and press Review."}
          </span>
        </div>
      )}
      {data && shown.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-800/80">
          {shown.slice(0, 50).map((trade) => (
            <li key={`${trade.kind}:${trade.id}`} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[13px] text-zinc-100">
                  {trade.side === "Long" ? "Buy" : "Sell"} {trade.symbol}{" "}
                  <span className={trade.pnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                    {trade.r !== null ? rText(trade.r) : money(trade.pnl, trade.currency)}
                  </span>
                  <span className="ml-2 text-[11px] text-zinc-500">
                    {when(trade.closedAt)} · {trade.kind === "broker" ? "Broker" : "Paper"}{trade.strategy ? ` · ${trade.strategy}` : ""}
                  </span>
                </p>
                {trade.review && (
                  <p className="mt-0.5 text-[11px] leading-5 text-zinc-400">
                    {[
                      trade.review.followedPlan ? labelOf(FOLLOWED_PLAN, trade.review.followedPlan) : null,
                      ...trade.review.moods.map((id) => labelOf(MOODS, id)),
                      ...trade.review.tags.map((id) => labelOf(TAGS, id)),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {trade.review.lesson ? <span className="block italic text-zinc-300">“{trade.review.lesson}”</span> : null}
                  </p>
                )}
              </div>
              <Button size="sm" variant={trade.review ? "ghost" : "secondary"} className="shrink-0 self-start sm:self-auto" onClick={() => setEditing(trade)}>
                <PencilLine size={13} /> {trade.review ? "Edit review" : "Review"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {data && shown.length > 50 && <p className="mt-2 text-[11px] text-zinc-500">Showing the 50 most recent.</p>}
      {editing && <ReviewDialog trade={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </section>
  );
}
