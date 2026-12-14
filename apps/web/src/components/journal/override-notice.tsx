import type { OverrideWarning } from "@trademind/shared/journal/override";
import { Button } from "../ui/button";

/** A reminder from the person's own journal, shown before they override their rules. It never blocks. */
export function OverrideNotice({ warning, goLabel, stopLabel, onGo, onStop }: { warning: OverrideWarning; goLabel: string; stopLabel: string; onGo: () => void; onStop: () => void }) {
  return (
    <div role="alert" className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-[12px] leading-5 text-amber-100">
      <p className="font-medium">{warning.title}</p>
      <p className="mt-1 text-amber-200/90">{warning.detail}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" onClick={onStop}>{stopLabel}</Button>
        <Button size="sm" variant="outline" onClick={onGo}>{goLabel}</Button>
      </div>
    </div>
  );
}
