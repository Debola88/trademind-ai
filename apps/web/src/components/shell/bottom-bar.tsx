"use client";

import Link from "next/link";
import { BrainCircuit, ClipboardCheck, Landmark, LayoutDashboard, Menu } from "lucide-react";
import type { PageId } from "@trademind/shared/trademind-types";
import { pageRouteMap } from "./navigation";
import { cx } from "../pages/shared";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "ai-signals", label: "Signals", icon: BrainCircuit },
  { id: "approvals", label: "Approvals", icon: ClipboardCheck },
  { id: "positions", label: "Positions", icon: Landmark },
] as const satisfies ReadonlyArray<{ id: PageId; label: string; icon: unknown }>;

/** Five thumb-reach tabs along the bottom of a phone; "More" opens the full menu. Hidden from tablet width up. */
export function BottomBar({ page, onMore }: { page: PageId; onMore: () => void }) {
  const item = "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-zinc-800 bg-zinc-950/95 backdrop-blur min-[761px]:hidden">
      {TABS.map((tab) => (
        <Link key={tab.id} href={pageRouteMap[tab.id]} aria-current={page === tab.id ? "page" : undefined} className={cx(item, page === tab.id ? "text-brand-300" : "text-zinc-400")}>
          <tab.icon size={18} aria-hidden="true" />
          {tab.label}
        </Link>
      ))}
      <button type="button" onClick={onMore} className={cx(item, "text-zinc-400")}>
        <Menu size={18} aria-hidden="true" />
        More
      </button>
    </nav>
  );
}
