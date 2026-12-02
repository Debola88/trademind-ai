"use client";

import type { Deployment } from "@/lib/client/strategies-api";
import { StrategyChecks } from "./strategy-checks";
import { StrategyOverview } from "./strategy-overview";
import { useFocusedDeployment } from "./use-focused-deployment";

// Overview and Technical Signals when one of the user's running strategies is
// in focus: they load its details once and show them.

function Loading({ error }: { error: string }) {
  return error ? (
    <p className="rounded-xl border border-rose-400/30 bg-rose-950/20 px-3 py-2 text-[12px] text-rose-200" role="alert">{error}</p>
  ) : (
    <div className="h-64 animate-pulse rounded-2xl bg-zinc-900/60" aria-label="Loading" />
  );
}

export function FocusedOverview({ deployment }: { deployment: Deployment }) {
  const { detail, error } = useFocusedDeployment(deployment.id);
  return detail ? <StrategyOverview detail={detail} /> : <Loading error={error} />;
}

export function FocusedSignals({ deployment }: { deployment: Deployment }) {
  const { detail, error } = useFocusedDeployment(deployment.id);
  return detail ? <StrategyChecks deployment={detail.deployment} checks={detail.checks} signals={detail.signals} /> : <Loading error={error} />;
}
