"use client";

import { useState } from "react";
import { AlertOctagon, AlertTriangle, Info } from "lucide-react";
import { describeLintPath, type LintFinding, type LintResult } from "@trademind/shared/strategy-dsl/lint";

const LEVELS: Array<{ level: LintFinding["level"]; title: string; icon: typeof Info; tone: string }> = [
  { level: "never", title: "Can never be true", icon: AlertOctagon, tone: "text-rose-300" },
  { level: "warning", title: "Worth checking", icon: AlertTriangle, tone: "text-amber-300" },
  { level: "info", title: "Notes", icon: Info, tone: "text-zinc-400" },
];

/** How many findings show before "Show all". */
const FIRST = 5;

/**
 * The rule check: problems that make a valid strategy behave differently from
 * what its rules appear to say. Shown under the validation line in the tester.
 */
export function RuleCheck({ result, blocked }: { result: LintResult; blocked: boolean }) {
  const [all, setAll] = useState(false);
  if (result.findings.length === 0) return null;
  const shown = all ? result.findings : result.findings.slice(0, FIRST);
  const hidden = result.findings.length - shown.length;

  return (
    <section
      aria-label="Rule check"
      className={`mt-3 rounded-lg border p-3 ${blocked ? "border-rose-400/30 bg-rose-950/15" : "border-amber-400/20 bg-amber-950/10"}`}
    >
      <p className="text-[12px] font-medium text-zinc-100">
        {blocked ? "These rules can never open a trade" : "Rule check"}
      </p>
      <p className="mt-0.5 text-[11px] leading-5 text-zinc-400">
        {blocked
          ? "A test would find no trades, so it is turned off until the problems below are fixed."
          : "The rules are valid, but some parts may not do what their names suggest."}
      </p>
      <div className="mt-2 space-y-2.5">
        {LEVELS.map(({ level, title, icon: Icon, tone }) => {
          const items = shown.filter((finding) => finding.level === level);
          if (items.length === 0) return null;
          return (
            <div key={level}>
              <p className={`flex items-center gap-1.5 text-[11px] font-medium ${tone}`}>
                <Icon size={13} aria-hidden="true" /> {title}
              </p>
              <ul className="mt-1 space-y-1.5">
                {items.map((finding) => (
                  <li key={`${finding.path}-${finding.message}`} className="text-[11px] leading-5 text-zinc-300">
                    <span className="mr-1.5 rounded border border-zinc-700/80 px-1 py-px text-[10px] whitespace-nowrap text-zinc-400">{describeLintPath(finding.path)}</span>
                    {finding.message}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {(hidden > 0 || all) && result.findings.length > FIRST && (
        <button type="button" onClick={() => setAll((value) => !value)} className="mt-2 text-[11px] text-brand-300 hover:underline">
          {all ? "Show fewer" : `Show all ${result.findings.length}`}
        </button>
      )}
    </section>
  );
}
