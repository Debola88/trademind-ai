"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { cn } from "../ui/button";
import { StackTable } from "../ui/stack-table";
import { useAdminApi } from "./admin-shell";

export type Column<Row> = {
  key: string;
  label: string;
  /** The server's sort key; omit for columns that cannot be sorted. */
  sort?: string;
  align?: "right";
  render: (row: Row) => ReactNode;
  /** Plain text for the CSV export (defaults to nothing). */
  csv?: (row: Row) => string | number | null;
};

/** Reads and writes the table's settings in the address, so views can be bookmarked. */
export function useQueryState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const set = useCallback(
    (changes: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      if (resetPage && !("page" in changes)) next.delete("page");
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    },
    [params, pathname, router],
  );
  return { params, set };
}

/** Fetches `endpoint` with the address's settings and reloads when they change. */
export function useAdminList<T>(endpoint: string) {
  const call = useAdminApi();
  const { params } = useQueryState();
  const query = params.toString();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    call<T>(`${endpoint}${query ? `?${query}` : ""}`)
      .then((result) => live && setData(result))
      .catch((cause) => live && setError(cause instanceof Error ? cause.message : "This could not be loaded."));
    return () => {
      live = false;
    };
  }, [call, endpoint, query, version]);
  return { data, error, reload: () => setVersion((value) => value + 1) };
}

function toCsv<Row>(columns: Column<Row>[], rows: Row[]) {
  const usable = columns.filter((column) => column.csv);
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [usable.map((column) => escape(column.label)).join(","), ...rows.map((row) => usable.map((column) => escape(column.csv!(row))).join(","))].join("\n");
}

/**
 * A server-sorted, paged table. Clicking a heading sorts by it (again to flip
 * the direction); the sort and page live in the address.
 */
export function AdminTable<Row>({
  columns,
  rows,
  total,
  page,
  pageSize,
  defaultSort,
  rowKey,
  onRowClick,
  rowClassName,
  exportName,
  empty = "Nothing matches.",
}: {
  columns: Column<Row>[];
  rows: Row[] | null;
  total: number;
  page: number;
  pageSize: number;
  defaultSort: string;
  rowKey: (row: Row) => string;
  onRowClick?: (row: Row) => void;
  rowClassName?: (row: Row) => string | undefined;
  exportName?: string;
  empty?: string;
}) {
  const { params, set } = useQueryState();
  const sort = params.get("sort") ?? defaultSort;
  const dir = params.get("dir") === "asc" ? "asc" : "desc";
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const csvHref = useMemo(() => (rows && exportName ? `data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(columns, rows))}` : null), [columns, rows, exportName]);

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-zinc-800">
        <StackTable className="w-full min-w-180 text-left text-[12px]">
          <thead className="border-b border-zinc-800 bg-zinc-950/60 text-[11px] text-zinc-500">
            <tr>
              {columns.map((column) => {
                const active = column.sort && column.sort === sort;
                return (
                  <th key={column.key} className={cn("px-3 py-2 font-medium", column.align === "right" && "text-right")} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                    {column.sort ? (
                      <button
                        type="button"
                        className={cn("inline-flex items-center gap-1 uppercase tracking-[inherit] hover:text-zinc-200", active && "text-zinc-200")}
                        onClick={() => set({ sort: column.sort!, dir: active && dir === "desc" ? "asc" : "desc" })}
                      >
                        {column.label}
                        {active && (dir === "asc" ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" />)}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900">
            {rows === null && (
              <tr><td colSpan={columns.length} className="px-3 py-6"><div className="h-16 animate-pulse rounded bg-zinc-900/60" /></td></tr>
            )}
            {rows?.length === 0 && (
              <tr><td colSpan={columns.length} className="px-3 py-8 text-center text-zinc-500">{empty}</td></tr>
            )}
            {rows?.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(onRowClick && "cursor-pointer hover:bg-zinc-900/60", rowClassName?.(row))}
              >
                {columns.map((column) => (
                  <td key={column.key} className={cn("px-3 py-2 align-top text-zinc-200", column.align === "right" && "text-right font-mono tabular-nums")}>
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </StackTable>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>{total.toLocaleString("en-GB")} {total === 1 ? "result" : "results"}</span>
        <span className="flex items-center gap-2">
          {csvHref && (
            <a href={csvHref} download={`${exportName}.csv`} className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100">
              <Download size={12} aria-hidden="true" /> Export this page (CSV)
            </a>
          )}
          <button type="button" disabled={page <= 1} onClick={() => set({ page: String(page - 1) }, false)} className="rounded p-1 hover:bg-zinc-800 disabled:opacity-40" aria-label="Previous page">
            <ChevronLeft size={14} />
          </button>
          Page {page} of {pages}
          <button type="button" disabled={page >= pages} onClick={() => set({ page: String(page + 1) }, false)} className="rounded p-1 hover:bg-zinc-800 disabled:opacity-40" aria-label="Next page">
            <ChevronRight size={14} />
          </button>
        </span>
      </div>
    </div>
  );
}

/** A search box and select filters that write to the address. */
export function TableFilters({ search, filters }: { search?: string; filters?: Array<{ key: string; label: string; options: Array<[string, string]> }> }) {
  const { params, set } = useQueryState();
  const [text, setText] = useState(params.get("q") ?? "");
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((params.get("q") ?? "") !== text) set({ q: text || null });
    }, 300);
    return () => clearTimeout(timer);
  }, [text, params, set]);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {search && (
        <input
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, 80))}
          placeholder={search}
          className="h-8 w-64 max-w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-[12px] text-zinc-100 outline-none focus:ring-2 focus:ring-brand-400"
          aria-label={search}
        />
      )}
      {filters?.map((filter) => (
        <select
          key={filter.key}
          value={params.get(filter.key) ?? ""}
          onChange={(event) => set({ [filter.key]: event.target.value || null })}
          className="h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-[12px] text-zinc-100"
          aria-label={filter.label}
        >
          <option value="">{filter.label}: all</option>
          {filter.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      ))}
    </div>
  );
}
