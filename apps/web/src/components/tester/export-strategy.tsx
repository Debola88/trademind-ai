"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { exportReport, exportStrategy, type ExportedCode } from "@trademind/shared/export";
import { compareEntries, parseTradeList, type ParityResult } from "@trademind/shared/export/parity";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

type Platform = "pine" | "mql5";
const NAMES: Record<Platform, string> = { pine: "TradingView (Pine Script)", mql5: "MetaTrader 5 (MQL5)" };

/** Writes the strategy's rules out as code for TradingView or MetaTrader 5, or says exactly what blocks it. */
const CANDLE_MS: Record<string, number> = { M15: 900_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000, W1: 604_800_000 };
const when = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** Compares a pasted TradingView/MetaTrader trade list with the tester's entries. */
function ParityCheck({ testerEntries, candleMs }: { testerEntries: number[] | null; candleMs: number }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ parity: ParityResult | null; problem: string | null; read: number } | null>(null);
  function check() {
    const parsed = parseTradeList(text);
    if (parsed.problem) return setResult({ parity: null, problem: parsed.problem, read: parsed.rowsRead });
    const found = compareEntries(testerEntries ?? [], parsed.entries.map((entry) => entry.ms), candleMs);
    const parity = found && found.verdict !== "none" ? found : null;
    setResult({ parity, problem: parity ? null : "None of the tester's trades fall in the period this list covers.", read: parsed.entries.length });
  }
  const verdictText = { close: "The platform and the tester took nearly the same trades.", partial: "Some trades match, some do not. Differences in indicator warm-up and fill rules explain a few; many mean the code or its settings differ.", different: "The trades mostly differ. Check the market, timeframe and date range match the test, and that the code ran unedited.", none: "" } as const;
  return (
    <div className="mt-5 border-t border-zinc-800 pt-4">
      <p className="text-[12px] font-medium text-zinc-200">Check it against the real platform</p>
      <p className="mt-1 text-[11px] leading-5 text-zinc-400">
        Run the code on the same market and timeframe, export its list of trades (TradingView: Strategy Tester, List of trades, export. MetaTrader: the report&apos;s deals), and paste it here. This compares the trade entries with the tester&apos;s. It is the only way to know the code behaves like the test.
      </p>
      {testerEntries === null ? (
        <p className="mt-2 text-[11px] text-amber-200">Run a test on these exact rules first, so there is something to compare with.</p>
      ) : (
        <>
          <textarea aria-label="Trade list from TradingView or MetaTrader" value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste the exported CSV here" className="mt-2 h-24 w-full rounded-md border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200" />
          <Button size="sm" className="mt-2" disabled={text.trim() === ""} onClick={check}>Compare</Button>
        </>
      )}
      {result?.problem && <p className="mt-2 text-[11px] text-amber-200">{result.problem}</p>}
      {result?.parity && (
        <div className="mt-3 rounded-md border border-zinc-800 p-3 text-[11px] leading-5 text-zinc-300" role="status">
          <p className="font-medium text-zinc-100">{verdictText[result.parity.verdict]}</p>
          <p className="mt-1">
            {result.parity.exact} of {result.parity.testerCount} tester entries matched exactly{result.parity.withinOneCandle > 0 ? `, ${result.parity.withinOneCandle} more within one candle` : ""}. The platform listed {result.parity.platformCount}. Its times were {result.parity.offsetHours === 0 ? "already in UTC" : `${result.parity.offsetHours > 0 ? "+" : ""}${result.parity.offsetHours} hours from UTC`}.
          </p>
          {result.parity.onlyTesterCount > 0 && <p className="mt-1">Only in the tester ({result.parity.onlyTesterCount}), e.g. {result.parity.onlyTester.map(when).join("; ")}.</p>}
          {result.parity.onlyPlatformCount > 0 && <p className="mt-1">Only on the platform ({result.parity.onlyPlatformCount}), e.g. {result.parity.onlyPlatform.map(when).join("; ")}.</p>}
          <p className="mt-1 text-zinc-500">Entries only: exits, sizes and costs are not compared. Fewer platform trades than the tester can simply mean the platform keeps less history.</p>
        </div>
      )}
    </div>
  );
}

export function ExportStrategy({ definition, valid, testerEntries = null }: { definition: unknown; valid: boolean; testerEntries?: number[] | null }) {
  const candleMs = CANDLE_MS[(definition as { entryTimeframe?: string })?.entryTimeframe ?? "H1"] ?? 3_600_000;
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<Platform>("pine");
  const report = useMemo(() => {
    if (!open || !valid) return null;
    try {
      return exportReport(definition);
    } catch {
      return null;
    }
  }, [open, valid, definition]);
  const result = useMemo<{ out: ExportedCode } | { problems: string[] } | null>(() => {
    if (!report) return null;
    if (report[platform].length > 0) return { problems: report[platform] };
    try {
      return { out: exportStrategy(definition, platform) };
    } catch (cause) {
      return { problems: [cause instanceof Error ? cause.message : "The strategy could not be exported."] };
    }
  }, [report, platform, definition]);

  function download(out: ExportedCode) {
    const url = URL.createObjectURL(new Blob([out.code], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = out.filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} disabled={!valid} title={valid ? undefined : "Fix the strategy's errors first"}>
        Export code
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Export to TradingView or MetaTrader</DialogTitle>
            <DialogDescription className="text-[11px] leading-5 text-zinc-400">
              Writes this strategy&apos;s rules as code you can run on your own chart. It is not compiled or checked here, so results can differ from the tester: read the notes, and try it on a demo account first.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 flex gap-2" role="group" aria-label="Platform">
            {(Object.keys(NAMES) as Platform[]).map((id) => (
              <Button key={id} size="sm" variant={platform === id ? "default" : "outline"} aria-pressed={platform === id} onClick={() => setPlatform(id)}>
                {NAMES[id]}
              </Button>
            ))}
          </div>
          {result && "problems" in result && (
            <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-[12px] leading-5 text-amber-100">
              <p className="font-medium">This strategy can&apos;t be exported to {NAMES[platform]} as it stands:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {result.problems.map((problem) => <li key={problem}>{problem}</li>)}
              </ul>
              <p className="mt-2 text-amber-200/80">Parts that can&apos;t match the tester exactly are refused rather than left out, so the code never quietly trades differently from the test.</p>
            </div>
          )}
          {result && "out" in result && (
            <div className="mt-3">
              <ul className="list-disc space-y-1 pl-5 text-[11px] leading-5 text-zinc-400">
                {result.out.notes.map((note) => <li key={note}>{note}</li>)}
              </ul>
              <textarea readOnly aria-label="Exported code" value={result.out.code} onFocus={(event) => event.currentTarget.select()} className="mt-3 h-72 w-full resize-y rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-4 text-zinc-200" />
              <div className="mt-3 flex gap-2">
                <Button size="sm" onClick={() => void navigator.clipboard.writeText(result.out.code).then(() => toast.success("Code copied."), () => toast.error("Could not copy. Select the code and copy it."))}>Copy code</Button>
                <Button size="sm" variant="outline" onClick={() => download(result.out)}>Download {result.out.filename}</Button>
              </div>
            </div>
          )}
          {result && "out" in result && <ParityCheck testerEntries={testerEntries} candleMs={candleMs} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
