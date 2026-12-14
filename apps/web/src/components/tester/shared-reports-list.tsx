"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

type Share = { id: string; path: string; strategyName: string; pairs: string[]; createdAt: string; views: number };

/** The public links the user has switched on, each with a way to switch it off. */
export function SharedReportsList() {
  const [shares, setShares] = useState<Share[] | null>(null);
  const load = useCallback(() => {
    fetch("/api/tester/shares", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { shares: [] }))
      .then((body: { shares: Share[] }) => setShares(body.shares))
      .catch(() => setShares([]));
  }, []);
  useEffect(load, [load]);
  if (!shares || shares.length === 0) return null;

  async function off(id: string) {
    const response = await fetch(`/api/tester/shares/${id}`, { method: "DELETE" });
    if (!response.ok) return toast.error("The link could not be switched off.");
    toast.success("The link is switched off.");
    load();
  }

  return (
    <section className="panel" aria-label="Shared reports">
      <h2 className="text-sm font-semibold text-zinc-100">Shared reports</h2>
      <ul className="mt-3 divide-y divide-zinc-800 text-[12px]">
        {shares.map((share) => (
          <li key={share.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-zinc-300">
              {share.strategyName} · {share.pairs.join(", ")} · {share.createdAt.slice(0, 10)} · {share.views} {share.views === 1 ? "view" : "views"}
            </span>
            <span className="flex gap-2">
              <button type="button" className="text-brand-300 hover:underline" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${share.path}`).then(() => toast.success("Link copied."))}>Copy link</button>
              <button type="button" className="text-red-300 hover:underline" onClick={() => void off(share.id)}>Switch off</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
