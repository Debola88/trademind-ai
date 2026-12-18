"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { formatPrice } from "@/components/pages/shared";
import { usePresenceHeartbeat } from "@/components/community/presence";
import { SignalModal } from "@/components/signals/signal-modal";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useFeatures } from "@/lib/client/use-features";
import { savePendingPaperOrder } from "@/lib/client/use-paper-trades";
import { paperOrderProblem } from "@/lib/official-signals/paper-order-check";
import { serverNow } from "@/lib/server-clock";
import type { Signal } from "@trademind/shared/trademind-types";
import { AppDataProvider, useAppData } from "./app-data";
import { CommandPalette } from "./command-palette";
import { pageTitle } from "./navigation";
import { AnnouncementBanner } from "./announcement-banner";
import { AppFooter, PageAlert, PageHeading, Toast } from "./page-frame";
import { Sidebar, useMobileNav } from "./sidebar";
import { TermsGate } from "./terms-gate";
import { Topbar } from "./topbar";
import { BottomBar } from "./bottom-bar";

/**
 * The frame around every signed-in page, rendered once by app/(app)/layout.tsx:
 * sidebar, top bar, page heading, toasts and the signal dialog. Only the page
 * area (children) changes when the user navigates.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AppDataProvider>
      <Frame>{children}</Frame>
    </AppDataProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const app = useAppData();
  const { page, account, paper, official } = app;
  const features = useFeatures();
  // While the app is open: connections see this user online, and the day
  // counts towards active users. Runs whether or not the community is on.
  usePresenceHeartbeat(true);
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useMobileNav();
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Tablets start with the icon-only sidebar, so pages keep a usable width.
  useEffect(() => {
    if (window.matchMedia("(min-width: 761px) and (max-width: 1099px)").matches) setCollapsed(true);
  }, []);

  // Any navigation closes the phone drawer.
  useEffect(() => {
    setMobileNav(false);
  }, [pathname, setMobileNav]);

  /** Hands the signal's levels, at the price the user will get, to the Paper Trading form. */
  function acceptSignal(signal: Signal, actualEntry: number, quoteTimestamp: string) {
    const problem = paperOrderProblem(signal, actualEntry, quoteTimestamp, serverNow());
    if (problem) {
      app.notify(problem);
      return;
    }
    if (signal.direction === "WAIT") return;
    const saved = savePendingPaperOrder({
      pair: signal.pair,
      side: signal.direction,
      entry: formatPrice(signal.pair, actualEntry),
      stop: formatPrice(signal.pair, signal.stop),
      target: formatPrice(signal.pair, signal.target),
      quoteTimestamp,
      createdAt: Date.now(),
    });
    if (!saved) {
      app.notify("The paper order could not be loaded. Please check browser storage and try again.");
      return;
    }
    app.go("paper-trading");
  }

  const selected = app.selectedSignal;

  return (
    <div className="app-shell">
      <Sidebar
        page={page}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((value) => !value)}
        mobileOpen={mobileNav}
        onCloseMobile={() => setMobileNav(false)}
        onNavigate={() => setMobileNav(false)}
        onOpenSettings={() => app.go("settings")}
        showCommunity={Boolean(features?.community)}
        accountEmail={account.email}
        signingOut={account.signingOut}
        onSignOut={account.signOut}
      />

      <div className={collapsed ? "main-shell main-shell-collapsed" : "main-shell"}>
        <Topbar
          title={pageTitle[page]}
          mobileNavOpen={mobileNav}
          onToggleMobileNav={() => setMobileNav((value) => !value)}
          onOpenSearch={() => setSearchOpen(true)}
          accountEmail={account.email}
          signingOut={account.signingOut}
          onSignOut={account.signOut}
        />
        <main className="content-area max-[760px]:pb-20">
          <PageHeading page={page} />
          {app.notice && <Toast message={app.notice} onDismiss={app.dismissNotice} />}
          {official.storageError && ["overview", "strategy-builder", "backtesting"].includes(page) && <PageAlert message={official.storageError} />}
          {paper.error && ["overview", "paper-trading", "trade-history"].includes(page) && <PageAlert message={paper.error} />}
          <AnnouncementBanner />
          {children}
          <TermsGate />
        </main>
        <AppFooter />
      </div>

      <BottomBar page={page} onMore={() => setMobileNav(true)} />

      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />

      {selected && (
        <Dialog open onOpenChange={(open) => !open && app.setSelectedSignal(null)}>
          <DialogContent aria-labelledby="signal-modal-title">
            <SignalModal
              signal={selected}
              onClose={() => app.setSelectedSignal(null)}
              onAccept={(actualEntry, quoteTimestamp) => acceptSignal(selected, actualEntry, quoteTimestamp)}
              onReject={() => {
                app.signals.remove(selected);
                app.setSelectedSignal(null);
                app.notify("Signal removed from your active review list.");
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
