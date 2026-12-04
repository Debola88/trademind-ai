"use client";

import { useCallback, useEffect, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { apiCall } from "@/lib/client/http";
import { relativeTime } from "@/lib/client/format";
import { cn } from "../ui/button";

type Item = { id: string; category: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string };
type Feed = { unread: number; items: Item[] };

const POLL_MS = 60_000;

/** The top bar's bell: unread count, the latest notifications, mark as read, clear. */
export function NotificationBell() {
  const router = useRouter();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setFeed(await apiCall<Feed>("/api/notifications"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notifications are unavailable.");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function markRead(body: { ids: string[] } | { all: true }) {
    try {
      setFeed(await apiCall<Feed>("/api/notifications", { method: "POST", body }));
    } catch {
      // Reading a notification must never get in the way; the next poll catches up.
    }
  }

  async function clearAll() {
    try {
      setFeed(await apiCall<Feed>("/api/notifications", { method: "DELETE" }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notifications could not be cleared.");
    }
  }

  function openItem(item: Item) {
    if (!item.readAt) void markRead({ ids: [item.id] });
    setOpen(false);
    if (item.link) router.push(item.link);
  }

  const unread = feed?.unread ?? 0;

  return (
    <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) void load(); }}>
      <Popover.Trigger
        className="relative grid h-9 w-9 place-items-center rounded-md border border-zinc-700/80 bg-zinc-900/60 text-zinc-200 transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <Bell size={17} aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-brand-300 px-1 text-center font-mono text-[9px] font-bold leading-4 text-zinc-950 tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="z-50 w-88 max-w-[calc(100vw-1.5rem)] rounded-lg border border-zinc-700 bg-[#0d0f13] shadow-xl shadow-black/40 focus:outline-none">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
            <p className="text-[12px] font-medium text-zinc-100">Notifications</p>
            <button
              type="button"
              disabled={unread === 0}
              onClick={() => void markRead({ all: true })}
              className="text-[11px] text-brand-300 hover:underline disabled:text-zinc-600 disabled:no-underline"
            >
              Mark all read
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto" aria-live="polite">
            {error && <p className="px-3 py-4 text-[11px] text-rose-300">{error}</p>}
            {!feed && !error && <div className="m-3 h-16 animate-pulse rounded bg-zinc-900" />}
            {feed && feed.items.length === 0 && (
              <p className="px-3 py-8 text-center text-[11px] text-zinc-500">Nothing yet. Signals and trades from your strategies appear here.</p>
            )}
            {feed?.items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openItem(item)}
                className={cn(
                  "flex w-full gap-2.5 border-b border-zinc-900 px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-zinc-900/70",
                  !item.readAt && "bg-brand-300/[0.03]",
                )}
              >
                <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", item.readAt ? "bg-transparent" : "bg-brand-300")} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] leading-5 text-zinc-100">{item.title}</span>
                  {item.body && <span className="block truncate text-[11px] text-zinc-400">{item.body}</span>}
                  <span className="text-[10px] text-zinc-500">{relativeTime(item.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-zinc-800 px-3 py-2">
            <button
              type="button"
              disabled={!feed || feed.items.length === 0}
              onClick={() => void clearAll()}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:text-zinc-600"
            >
              Clear
            </button>
            <a href="/settings#notifications" className="text-[11px] text-zinc-400 hover:text-zinc-200">Notification settings</a>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
