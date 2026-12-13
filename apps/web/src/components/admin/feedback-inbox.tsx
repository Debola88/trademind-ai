"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { dateTime, Pill } from "./admin-format";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Item = { id: string; user_id: string | null; email: string; username: string | null; kind: string; body: string; page: string | null; status: string; handled_by: string | null; handled_at: string | null; created_at: string };

const KIND_TONE: Record<string, "red" | "brand" | "amber" | "zinc"> = { problem: "red", idea: "brand", question: "amber", other: "zinc" };

/** Messages sent with "Help & feedback". Reply from your own email; mark them done here. */
export function FeedbackInbox({ canHandle }: { canHandle: boolean }) {
  const call = useAdminApi();
  const [status, setStatus] = useState<"open" | "done" | "all">("open");
  const [data, setData] = useState<{ open: number; items: Item[] } | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const load = useCallback(() => {
    call<{ open: number; items: Item[] }>(`/api/admin/feedback?status=${status}`).then(setData, (cause) => setError(cause instanceof Error ? cause.message : "The inbox could not be loaded."));
  }, [call, status]);
  useEffect(load, [load]);

  const mark = (id: string, done: boolean) => call("/api/admin/feedback", { method: "POST", body: { id, done } }).then(load, (cause) => setError(cause instanceof Error ? cause.message : "Not saved."));

  return (
    <div className="space-y-4">
      <AdminHeading title={`Help & feedback${data ? ` (${data.open} open)` : ""}`} description="Messages people sent from inside the app. Reply from your own email; the address is the one they sign in with." />
      <div className="flex gap-1.5 text-[11px]">
        {(["open", "done", "all"] as const).map((value) => (
          <button key={value} type="button" onClick={() => setStatus(value)} className={`rounded-full border px-2.5 py-1 ${status === value ? "border-brand-300 text-brand-200" : "border-zinc-700 text-zinc-400"}`}>{value}</button>
        ))}
      </div>
      <ul className="space-y-2">
        {data?.items.length === 0 && <li className="text-[12px] text-zinc-500">Nothing here.</li>}
        {data?.items.map((item) => (
          <li key={item.id} className="rounded-md border border-zinc-800 p-3 text-[12px]">
            <p className="flex flex-wrap items-center gap-1.5 text-zinc-400">
              <Pill tone={KIND_TONE[item.kind] ?? "zinc"}>{item.kind}</Pill>
              {item.user_id ? <Link href={`/admin/users/${item.user_id}`} className="text-zinc-200 hover:underline">{item.username ? `@${item.username}` : item.email}</Link> : <span className="text-zinc-200">{item.email} (account deleted)</span>}
              <span>· {dateTime(item.created_at)}</span>
              {item.page && <span>· from <code>{item.page}</code></span>}
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-zinc-100">{item.body}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
              <a href={`mailto:${item.email}?subject=${encodeURIComponent("Re: your message to CorraTrade")}`} className="text-brand-300 hover:underline">Reply by email</a>
              {canHandle && (item.status === "open"
                ? <button type="button" onClick={() => void mark(item.id, true)} className="text-zinc-300 hover:underline">Mark done</button>
                : <button type="button" onClick={() => void mark(item.id, false)} className="text-zinc-400 hover:underline">Reopen</button>)}
              {item.status === "done" && <span className="text-zinc-500">Done by {item.handled_by ?? "?"} {dateTime(item.handled_at)}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
