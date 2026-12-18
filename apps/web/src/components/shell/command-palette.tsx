"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Bell, CornerDownLeft, Layers, OctagonX, Plug, Plus } from "lucide-react";
import { brokersApi } from "@/lib/client/brokers-api";
import { openKillSwitch } from "./kill-switch";
import { useFeatures } from "@/lib/client/use-features";
import { testerApi, type SavedStrategy } from "@/lib/tester/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { navGroups, pageRouteMap, pageTitle } from "./navigation";

/** "g" then a letter jumps to a page, like in many web apps. */
const GO_KEYS: Record<string, keyof typeof pageRouteMap> = {
  o: "overview",
  s: "strategies",
  t: "tester",
  a: "approvals",
  p: "positions",
  h: "trade-history",
  c: "community",
  ",": "settings",
};

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["⌘", "K"], label: "Search pages, strategies and actions (Ctrl+K on Windows)" },
  { keys: ["?"], label: "Show these shortcuts" },
  ...Object.entries(GO_KEYS).map(([key, page]) => ({ keys: ["g", key], label: `Go to ${pageTitle[page]}` })),
];

/** Keyboard shortcuts are ignored while the user is typing. */
function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)));
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">{children}</kbd>;
}

/**
 * ⌘K / Ctrl+K: jump to any page or saved strategy, or start a common action.
 * "?" lists the keyboard shortcuts; "g" then a letter goes straight to a page.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const features = useFeatures();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [strategies, setStrategies] = useState<SavedStrategy[] | null>(null);
  // The kill switch is offered only to people with a broker connected, as in the top bar.
  const [canHalt, setCanHalt] = useState(false);
  const pendingGo = useRef<number | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
        return;
      }
      if (open || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (event.key === "?") {
        event.preventDefault();
        setShowShortcuts(true);
      } else if (event.key === "g") {
        pendingGo.current = window.setTimeout(() => (pendingGo.current = null), 1000);
      } else if (pendingGo.current !== null && GO_KEYS[event.key]) {
        window.clearTimeout(pendingGo.current);
        pendingGo.current = null;
        router.push(pageRouteMap[GO_KEYS[event.key]]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange, router]);

  // Saved strategies are fetched when the palette first opens, not on every page.
  useEffect(() => {
    if (!open) return;
    if (strategies === null) testerApi.listStrategies().then(({ strategies: list }) => setStrategies(list), () => setStrategies([]));
    brokersApi.overview().then((overview) => setCanHalt(overview.connections.length > 0 && !overview.halted), () => setCanHalt(false));
  }, [open, strategies]);

  function run(path: string) {
    onOpenChange(false);
    router.push(path);
  }

  const groups = navGroups.filter((group) => group.label !== "COMMUNITY" || features?.community);
  const item = "flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] text-zinc-300 data-[selected=true]:bg-zinc-800 data-[selected=true]:text-zinc-100";
  const heading = "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-zinc-500";

  return (
    <>
      <Command.Dialog
        open={open}
        onOpenChange={onOpenChange}
        label="Go to a page or strategy"
        overlayClassName="fixed inset-0 z-50 bg-black/60"
        contentClassName="fixed left-1/2 top-[18vh] z-50 w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-lg border border-zinc-700 bg-[var(--surface)] shadow-2xl"
      >
        <Command.Input
          placeholder="Go to a page, a strategy, or an action…"
          className="h-11 w-full border-b border-zinc-800 bg-transparent px-4 text-[13px] text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        <Command.List className={`max-h-[50vh] overflow-y-auto p-1.5 ${heading}`}>
          <Command.Empty className="px-3 py-6 text-center text-[12px] text-zinc-500">Nothing matches.</Command.Empty>
          {canHalt && (
            <Command.Group heading="Safety">
              <Command.Item
                className={`${item} text-rose-200 data-[selected=true]:text-rose-100`}
                value="kill switch stop all trading halt"
                onSelect={() => {
                  onOpenChange(false);
                  openKillSwitch();
                }}
              >
                <OctagonX size={14} aria-hidden="true" /> Stop all trading (kill switch)
              </Command.Item>
            </Command.Group>
          )}
          <Command.Group heading="Actions">
            <Command.Item className={item} onSelect={() => run(pageRouteMap["strategy-new"])}>
              <Plus size={14} aria-hidden="true" /> New strategy
            </Command.Item>
            <Command.Item className={item} value="connect broker account" onSelect={() => run("/settings#connections")}>
              <Plug size={14} aria-hidden="true" /> Connect a broker
            </Command.Item>
            <Command.Item className={item} value="notification email preferences" onSelect={() => run("/settings#notifications")}>
              <Bell size={14} aria-hidden="true" /> Notification settings
            </Command.Item>
          </Command.Group>
          {strategies && strategies.length > 0 && (
            <Command.Group heading="My strategies">
              {strategies.map((strategy) => (
                <Command.Item key={strategy.id} className={item} value={`strategy ${strategy.name} ${strategy.id}`} onSelect={() => run(`/tester?strategy=${strategy.id}`)}>
                  <Layers size={14} aria-hidden="true" /> {strategy.name}
                </Command.Item>
              ))}
            </Command.Group>
          )}
          {groups.map((group) => (
            <Command.Group key={group.label} heading={group.label.toLowerCase()}>
              {group.items.map(({ id, label, icon: Icon }) => (
                <Command.Item key={id} className={item} value={`page ${label}`} onSelect={() => run(pageRouteMap[id])}>
                  <Icon size={14} aria-hidden="true" /> {label}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
          {/* Pages that share a menu entry (or were retired from the menu) can still be reached by search. */}
          <Command.Group heading="more pages">
            {(["market-analysis", "trade-history", "strategy-builder", "backtesting"] as const).map((id) => (
              <Command.Item key={id} className={item} value={`page ${pageTitle[id]}`} onSelect={() => run(pageRouteMap[id])}>
                {pageTitle[id]}
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
        <div className="flex items-center gap-3 border-t border-zinc-800 px-3 py-2 text-[10px] text-zinc-500">
          <span className="inline-flex items-center gap-1"><CornerDownLeft size={11} aria-hidden="true" /> open</span>
          <span><Kbd>esc</Kbd> close</span>
          <button type="button" className="ml-auto hover:text-zinc-300" onClick={() => { onOpenChange(false); setShowShortcuts(true); }}>
            All shortcuts <Kbd>?</Kbd>
          </button>
        </div>
      </Command.Dialog>

      <Dialog open={showShortcuts} onOpenChange={setShowShortcuts}>
        <DialogContent className="max-w-100">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Keyboard shortcuts</DialogTitle>
            <DialogDescription className="text-[11px] text-zinc-500">They work anywhere except while you are typing.</DialogDescription>
          </DialogHeader>
          <dl className="mt-3 divide-y divide-zinc-800 text-[12px]">
            {SHORTCUTS.map(({ keys, label }) => (
              <div key={label} className="flex items-center justify-between gap-4 py-1.5">
                <dt className="text-zinc-300">{label}</dt>
                <dd className="flex shrink-0 gap-1">{keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}
