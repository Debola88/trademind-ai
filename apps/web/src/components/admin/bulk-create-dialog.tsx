"use client";

import { useMemo, useState } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { parseRows } from "@/lib/admin/parse-rows";
import { useAdminApi } from "./admin-shell";

type Result = { row: number; email: string; ok: boolean; message: string };

export function BulkCreateDialog({ canGrantPlans, onClose, onDone }: { canGrantPlans: boolean; onClose: () => void; onDone: () => void }) {
  const call = useAdminApi();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const rows = useMemo(() => {
    try {
      return parseRows(text);
    } catch {
      return [];
    }
  }, [text]);
  const needsPlans = rows.some((row) => row.plan && row.plan !== "free");

  async function create() {
    setBusy(true);
    setError("");
    try {
      const result = await call<{ results: Result[] }>("/api/admin/users/bulk", { method: "POST", body: { rows } });
      setResults(result.results);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The accounts could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] max-w-160 overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Create accounts from a list</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            Paste rows from a spreadsheet or CSV with the columns <code>email, username, display name, country, plan, until</code> (only email and username are needed; plan is free, pro or comp; until is a date like 2027-01-31 or &quot;none&quot;). Up to 200 at a time. Each person gets their own invitation to choose a password.
          </DialogDescription>
        </DialogHeader>
        {!results ? (
          <>
            <textarea value={text} onChange={(event) => setText(event.target.value.slice(0, 100_000))} rows={8} placeholder={"email,username,plan,until\nada@example.com,ada_fx,comp,2027-01-31\nbola@example.com,bola_trades,free,"} className="mt-3 w-full rounded-md border border-zinc-700 bg-zinc-950/80 p-2 font-mono text-[11px] text-zinc-100" aria-label="Rows to create" />
            <p className="mt-2 text-[11px] text-zinc-400">{rows.length} row{rows.length === 1 ? "" : "s"} read{rows.length > 0 && `: ${rows.slice(0, 3).map((row) => `${row.email} (@${row.username || "?"}, ${row.plan})`).join("; ")}${rows.length > 3 ? "…" : ""}`}</p>
            {needsPlans && !canGrantPlans && <p className="mt-1 text-[11px] text-amber-300">Some rows give Pro, which needs the "Plans and trials" permission; those rows will be refused.</p>}
            {rows.length > 200 && <p className="mt-1 text-[11px] text-rose-300">At most 200 rows at a time.</p>}
            {error && <p className="mt-2 text-[11px] text-rose-300" role="alert">{error}</p>}
            <DialogFooter className="mt-4">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
              <Button size="sm" onClick={() => void create()} disabled={busy || rows.length === 0 || rows.length > 200}>{busy ? "Creating…" : `Create ${rows.length} account${rows.length === 1 ? "" : "s"}`}</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <p className="mt-3 text-[12px] text-zinc-200">{results.filter((row) => row.ok).length} created, {results.filter((row) => !row.ok).length} not created.</p>
            <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto text-[12px]">
              {results.map((row) => <li key={row.row} className={row.ok ? "text-zinc-300" : "text-rose-300"}>Row {row.row} · {row.email || "(no email)"}: {row.message}</li>)}
            </ul>
            <DialogFooter className="mt-4"><Button size="sm" onClick={onClose}>Done</Button></DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
