"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { brokersApi, type BrokersOverview } from "@/lib/client/brokers-api";

/** "2 practice, 1 live" from the user's broker connections. */
export function describeConnections(connections: BrokersOverview["connections"]): string {
  const active = connections.filter((connection) => connection.status !== "disconnected");
  if (active.length === 0) return "None";
  const practice = active.filter((connection) => connection.environment === "practice").length;
  const live = active.length - practice;
  return [practice && `${practice} practice`, live && `${live} live`].filter(Boolean).join(", ");
}

/** "Admin", "Pro trial · 2 days left", "Pro" or "Free". */
export function describePlan(overview: Pick<BrokersOverview, "plan" | "trialEndsAt" | "admin">, now = Date.now()): string {
  if (overview.admin) return "Admin";
  const trialLeft = overview.trialEndsAt ? Date.parse(overview.trialEndsAt) - now : 0;
  if (trialLeft > 0) {
    const hours = Math.ceil(trialLeft / 3_600_000);
    return `Pro trial · ${hours > 24 ? `${Math.ceil(hours / 24)} days` : `${hours} h`} left`;
  }
  return overview.plan === "pro" ? "Pro" : "Free";
}

/**
 * The sidebar card that says where the user's trades go: their plan, the
 * brokers they connected, and whether live trading is on or stopped.
 */
export function AccountStatusCard() {
  const [overview, setOverview] = useState<BrokersOverview | null>(null);
  // The sidebar stays mounted between pages, so reload on each page change:
  // a broker connected in Settings then shows up on the next click.
  const pathname = usePathname();

  useEffect(() => {
    let current = true;
    brokersApi.overview().then(
      (next) => current && setOverview(next),
      () => current && setOverview((previous) => previous),
    );
    return () => {
      current = false;
    };
  }, [pathname]);

  const live = overview?.connections.some((connection) => connection.environment === "live" && connection.status === "active") ?? false;
  const tradingState = !overview ? "…" : overview.halted ? "Stopped" : live && overview.liveEnabled ? "Live" : "Practice only";

  return (
    <div className="feed-card">
      <div className="feed-heading max-[760px]:hidden">
        <span className="status-dot" />
        <span>YOUR ACCOUNT</span>
      </div>
      <div className="feed-line">
        <span>Plan</span>
        <strong>{overview ? describePlan(overview) : "…"}</strong>
      </div>
      {/* On a phone the card is one row (plan and trading state) so the menu keeps its height. */}
      <div className="feed-line max-[760px]:hidden">
        <span>Brokers</span>
        <strong>{overview ? describeConnections(overview.connections) : "…"}</strong>
      </div>
      <div className="feed-line">
        <span>Trading</span>
        <strong className={overview?.halted ? "text-rose-300" : tradingState === "Live" ? "green" : undefined}>{tradingState}</strong>
      </div>
    </div>
  );
}

/** Two letters for an avatar, from the email's name part. */
export function initialsOf(email: string): string {
  const name = email.split("@")[0]?.replace(/[^a-z0-9]/gi, "") ?? "";
  return name.slice(0, 2).toUpperCase() || "?";
}
