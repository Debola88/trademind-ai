"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Megaphone, X } from "lucide-react";
import { apiCall } from "@/lib/client/http";
import { cn } from "../ui/button";

type Announcement = { id: string; body: string; tone: "info" | "warning"; link: string | null };

const DISMISSED = "corratrade:dismissed-announcements";

function readDismissed(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED) ?? "[]") as string[];
  } catch {
    return [];
  }
}

/** Announcements from the CorraTrade team, shown above every page until dismissed. */
export function AnnouncementBanner() {
  const [items, setItems] = useState<Announcement[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => {
    setDismissed(readDismissed());
    apiCall<{ announcements: Announcement[] }>("/api/announcements").then((result) => setItems(result.announcements), () => {});
  }, []);
  const shown = items.filter((item) => !dismissed.includes(item.id));
  if (shown.length === 0) return null;
  const dismiss = (id: string) => {
    const next = [...dismissed, id].slice(-50);
    setDismissed(next);
    try {
      localStorage.setItem(DISMISSED, JSON.stringify(next));
    } catch {
      // Private windows may refuse storage; the banner simply comes back next visit.
    }
  };
  return (
    <div className="space-y-2" role="region" aria-label="Announcements">
      {shown.map((item) => (
        <div key={item.id} className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px]", item.tone === "warning" ? "border-amber-500/40 bg-amber-950/30 text-amber-100" : "border-brand-300/30 bg-brand-300/[0.06] text-zinc-100")}>
          <Megaphone size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            {item.body}
            {item.link && <> <Link href={item.link} className="underline">Learn more</Link></>}
          </p>
          <button type="button" onClick={() => dismiss(item.id)} className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100" aria-label="Dismiss announcement">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
