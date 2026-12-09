"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { ChallengeState } from "@trademind/shared/prop/guard";
import { strategiesApi } from "@/lib/client/strategies-api";
import { PanelTitle } from "../pages/shared";
import { ChallengeMeters } from "./prop-progress";

type Row = { id: string; name: string; firm: string; state: ChallengeState };

/** Dashboard: every prop challenge running under Challenge Guard. Shows nothing when there are none. */
export function ChallengesCard() {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    let live = true;
    strategiesApi
      .overview()
      .then((overview) => {
        const deployments = [
          ...overview.strategies.map((row) => row.deployment),
          ...overview.orphanedDeployments.map((row) => row.deployment),
        ].filter((deployment): deployment is NonNullable<typeof deployment> => Boolean(deployment));
        const next: Row[] = [];
        for (const deployment of deployments) {
          const state = overview.challenges?.[deployment.id];
          if (state && deployment.propChallenge) next.push({ id: deployment.id, name: deployment.name, firm: deployment.propChallenge.ruleset.name, state });
        }
        if (live) setRows(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (rows.length === 0) return null;
  return (
    <section className="panel" aria-label="Prop challenges">
      <PanelTitle title="Prop challenges" subtitle="Kept inside each firm's limits by Challenge Guard" action={<Link href="/strategies" className="text-[11px] text-brand-300 hover:underline">Manage</Link>} />
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        {rows.map((row) => (
          <div key={row.id} className="rounded-lg border border-zinc-800 p-3">
            <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-zinc-200">
              <ShieldCheck size={13} className="text-brand-300" aria-hidden /> {row.name}
              <span className="text-[11px] text-zinc-500">{row.firm} · {row.state.phaseName}</span>
              {row.state.targetReached && <span className="text-[11px] text-emerald-300">Target reached</span>}
              {row.state.breached && <span className="text-[11px] text-rose-300">Limit reached</span>}
            </p>
            <div className="mt-2"><ChallengeMeters state={row.state} compact /></div>
          </div>
        ))}
      </div>
    </section>
  );
}
