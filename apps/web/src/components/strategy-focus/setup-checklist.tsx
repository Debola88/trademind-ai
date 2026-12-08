"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { apiCall } from "@/lib/client/http";
import { useFeatures } from "@/lib/client/use-features";
import { cn } from "@/components/ui/button";

// The smaller setup steps that sit beside "Get started": a community
// username, a practice broker and two-step sign-in. Ticked from what the
// person has actually done; hidden once all are done or they dismiss it.

type Progress = { username: boolean; practiceBroker: boolean; twoStep: boolean };

const DISMISSED = "corratrade:setup-checklist-dismissed";

export function SetupChecklist() {
  const features = useFeatures();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISSED) === "1");
    } catch {
      setDismissed(false);
    }
    apiCall<Progress>("/api/onboarding").then(setProgress, () => setProgress(null));
  }, []);

  if (!progress || !features || dismissed) return null;
  const items = [
    ...(features.community
      ? [{ done: progress.username, title: "Choose your username", body: "Your name in the community, so other traders can find and message you.", href: "/community", action: "Choose one" }]
      : []),
    { done: progress.practiceBroker, title: "Connect a practice broker", body: "Optional. Lets a strategy place trades in a demo account, with no real money.", href: "/settings#connections", action: "Connect" },
    { done: progress.twoStep, title: "Turn on two-step sign-in", body: "A code from your phone at sign-in, so a stolen password is not enough.", href: "/settings#two-step", action: "Turn on" },
  ];
  if (items.every((item) => item.done)) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      // Storage can be blocked; it simply shows again next visit.
    }
  };

  return (
    <section className="panel" aria-labelledby="setup-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="setup-title" className="text-[14px] font-semibold text-zinc-50">Finish setting up</h2>
        <span className="flex items-center gap-3">
          <span className="font-mono text-[11px] text-zinc-500">{items.filter((item) => item.done).length} of {items.length} done</span>
          <button type="button" onClick={dismiss} className="-m-1.5 rounded p-2 text-zinc-500 hover:text-zinc-200" aria-label="Hide this checklist"><X size={14} /></button>
        </span>
      </div>
      <ul className="mt-3 grid gap-2 md:grid-cols-3">
        {items.map((item) => (
          <li key={item.title} className={cn("flex flex-col rounded-xl border p-3", item.done ? "border-zinc-800 bg-zinc-950/40 opacity-70" : "border-zinc-700 bg-zinc-950/60")}>
            <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              <span className={cn("grid size-5 place-items-center rounded-full border text-[10px]", item.done ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-300" : "border-zinc-600 text-zinc-500")} aria-hidden="true">
                {item.done ? <Check size={12} /> : null}
              </span>
              {item.title}
              {item.done && <span className="sr-only">(done)</span>}
            </span>
            <span className="mt-1 flex-1 text-[12px] text-zinc-400">{item.body}</span>
            {!item.done && <Link href={item.href} className="mt-2 text-[12px] text-brand-300 hover:underline">{item.action}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
