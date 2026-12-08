"use client";

import { useEffect, useState } from "react";
import { useAdminApi } from "./admin-shell";
import { dateTime, Section } from "./admin-format";

type Broadcast = { id: string; template: string; title: string | null; audience: number; created_at: string; by: string | null; queued: number; sent: number; failed: number; bounced: number; complained: number };

const rate = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : "—");

/** How each email broadcast was delivered. Opens and clicks are not tracked. */
export function BroadcastHistory() {
  const call = useAdminApi();
  const [rows, setRows] = useState<Broadcast[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    call<{ broadcasts: Broadcast[] }>("/api/admin/broadcasts").then((result) => setRows(result.broadcasts), (cause) => setError(cause instanceof Error ? cause.message : "Not loaded."));
  }, [call]);
  return (
    <Section title="Broadcasts sent">
      {error && <p className="text-[12px] text-rose-300">{error}</p>}
      {rows?.length === 0 && <p className="text-[12px] text-zinc-500">No broadcasts yet.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-160 text-left text-[12px]">
            <thead className="text-[10px] text-zinc-500">
              <tr>{["When", "Headline", "Audience", "Sent", "Waiting", "Failed", "Bounced", "Marked as spam"].map((label) => <th key={label} className="py-1 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="py-1.5 text-zinc-400">{dateTime(row.created_at)}<span className="block text-[10px] text-zinc-600">{row.by ?? ""}</span></td>
                  <td className="text-zinc-200">{row.title ?? row.template}<span className="block text-[10px] text-zinc-500">{row.template === "marketing" ? "Offer" : "Product update"}</span></td>
                  <td className="font-mono">{row.audience}</td>
                  <td className="font-mono">{row.sent}</td>
                  <td className="font-mono">{row.queued}</td>
                  <td className={`font-mono ${row.failed ? "text-rose-300" : ""}`}>{row.failed}</td>
                  <td className="font-mono">{row.bounced} <span className="text-zinc-500">({rate(row.bounced, row.sent)})</span></td>
                  <td className={`font-mono ${row.complained ? "text-amber-300" : ""}`}>{row.complained} <span className="text-zinc-500">({rate(row.complained, row.sent)})</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-zinc-500">Bounced and spam counts come from Resend reports. Keep spam complaints under 0.1%, or email providers start filtering everything you send.</p>
        </div>
      )}
    </Section>
  );
}
