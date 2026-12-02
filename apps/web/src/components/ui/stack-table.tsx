"use client";

import { useEffect, useRef, type TableHTMLAttributes } from "react";
import { cn } from "./button";

/**
 * A table that becomes a list of cards on phones: each row is a card and each
 * value is labelled with its column's heading (`.stack-table` in globals.css).
 * From 640px up it is an ordinary table.
 *
 * Cells are labelled from the header row here, so the tables using it need no
 * per-cell markup. Rows added later (more data, an expanded chart) are
 * labelled as they appear. A heading that is only for screen readers (an
 * "Explain" or "Chart" button column) gives its cells no visible label, and
 * cells spanning several columns are shown full width.
 */
export function StackTable({ className, children, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  const ref = useRef<HTMLTableElement>(null);

  useEffect(() => {
    const table = ref.current;
    if (!table) return;
    const label = () => {
      const headings = [...table.querySelectorAll("thead tr:last-child th")].map((th) =>
        // Visible heading text only: a heading inside .sr-only is not shown.
        th.querySelector(".sr-only") && th.textContent?.trim() === th.querySelector(".sr-only")?.textContent?.trim() ? "" : (th.textContent ?? "").trim(),
      );
      for (const row of table.querySelectorAll("tbody tr")) {
        let column = 0;
        for (const cell of row.children) {
          if (!(cell instanceof HTMLTableCellElement)) continue;
          const wanted = cell.colSpan > 1 ? "" : (headings[column] ?? "");
          if (cell.dataset.label !== wanted) cell.dataset.label = wanted;
          column += cell.colSpan;
        }
      }
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(table, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <table ref={ref} className={cn("stack-table", className)} {...props}>
      {children}
    </table>
  );
}
