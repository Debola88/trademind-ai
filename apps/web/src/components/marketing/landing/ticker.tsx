import type { CSSProperties } from "react";
import { ASSET_CLASS_LABELS, INSTRUMENTS } from "@trademind/shared/instruments/registry";
import styles from "./landing.module.css";

/** Every market CorraTrade supports, scrolling past like a tape. */
export function Ticker() {
  const items = INSTRUMENTS.map((instrument) => ({
    symbol: instrument.symbol,
    name: instrument.name,
    kind: (ASSET_CLASS_LABELS as Record<string, string>)[instrument.assetClass] ?? instrument.assetClass,
  }));
  return (
    <div className={`${styles.marquee} border-y border-[var(--line)] bg-white/[0.012] py-3.5`} aria-label={`${items.length} supported markets`}>
      <div className={styles.marqueeTrack} style={{ "--duration": "70s" } as CSSProperties}>
        {[0, 1].map((copy) => (
          <ul key={copy} className="flex shrink-0" aria-hidden={copy === 1}>
            {items.map((item) => (
              <li key={item.symbol} className="flex items-center gap-2.5 whitespace-nowrap px-6 font-mono text-[12px]">
                <span className="text-[var(--text)]">{item.symbol}</span>
                <span className="text-[var(--dim)]">{item.name}</span>
                <span className="rounded border border-[var(--line)] px-1.5 py-px text-[9.5px] uppercase tracking-wider text-[var(--lime)]">{item.kind}</span>
                <span className="pl-4 text-white/10">/</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}
