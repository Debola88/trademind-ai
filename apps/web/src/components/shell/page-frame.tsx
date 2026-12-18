"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw, ShieldCheck, X } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import type { PageId } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { pageDescriptions, pageRouteMap, pageTitle } from "./navigation";
import { FeedbackButton } from "./feedback-button";

function greeting(now: Date) {
  const hour = now.getHours();
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
}

/**
 * The greeting follows the viewer's own clock, so it is morning for someone in
 * Lagos while it is night in New York. The server cannot know the viewer's
 * time zone, so it renders a neutral "Hello" and the browser sets the real one
 * on load (and again each time the hour changes).
 */
function useGreeting() {
  const [text, setText] = useState("Hello");
  useEffect(() => {
    const update = () => setText(greeting(new Date()));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, []);
  return text;
}

/** Pages that show live prices or orders: a reload there is useful. Account pages (billing, settings) do not need one. */
const REFRESHABLE = new Set<PageId>(["overview", "ai-signals", "market-analysis", "approvals", "positions", "execution", "paper-trading", "trade-history", "strategies", "portfolio-lab"]);

/** Pages that share one menu entry link to each other under their title. */
const RELATED_PAGES: Partial<Record<PageId, PageId[]>> = {
  "ai-signals": ["market-analysis"],
  "market-analysis": ["ai-signals"],
  positions: ["trade-history"],
  "trade-history": ["positions"],
};

/** The title block at the top of every page. */
export function PageHeading({ page }: { page: PageId }) {
  const overview = page === "overview";
  const hello = useGreeting();
  return (
    <div className="page-heading">
      <div>
        {/* On a phone the label and description are dropped: the top bar and the page itself already say where you are. */}
        <div className="eyebrow max-sm:hidden">{overview ? "Daily brief" : "Workspace"}</div>
        <h1>{overview ? hello : pageTitle[page]}</h1>
        <p className="max-sm:hidden">{pageDescriptions[page]}</p>
        {RELATED_PAGES[page] && (
          <p className="mt-1 text-[12px]">
            {RELATED_PAGES[page]!.map((other) => (
              <Link key={other} href={pageRouteMap[other]} className="text-brand-300 hover:underline">
                {pageTitle[other]} →
              </Link>
            ))}
          </p>
        )}
      </div>
      {REFRESHABLE.has(page) && (
        <div className="heading-actions">
          <Button
            variant="secondary"
            onClick={() => window.location.reload()}
            aria-label="Refresh this page"
            className="h-9 rounded-full border border-white/10 bg-white/[0.03] px-4 text-zinc-100 hover:bg-white/[0.07] max-sm:w-9 max-sm:px-0"
          >
            <RotateCcw size={14} /> <span className="max-sm:hidden">Refresh</span>
          </Button>
        </div>
      )}
    </div>
  );
}

/** The short confirmation shown after an action. */
export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div role="status" className="toast">
      <CheckCircle2 size={16} />
      {message}
      <Button variant="ghost" size="icon" className="ml-1.25 h-7 w-7 text-zinc-400" onClick={onDismiss} aria-label="Dismiss message">
        <X size={15} />
      </Button>
    </div>
  );
}

/** A problem that affects the whole page, such as storage being unavailable. */
export function PageAlert({ message }: { message: string }) {
  return (
    <div role="alert" className="notice-box">
      <AlertTriangle size={17} />
      <p>{message}</p>
    </div>
  );
}

export function AppFooter() {
  return (
    <footer className="app-footer">
      <span>{BRAND_NAME}</span>
      <FeedbackButton />
      <span>
        <ShieldCheck size={13} /> Past results do not predict future ones · Not financial advice
      </span>
    </footer>
  );
}
