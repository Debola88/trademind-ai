"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { BrokerCatalogItem, DirectoryBroker } from "@/lib/client/brokers-api";
import { Input } from "../ui/input";

const PLATFORM_LABEL: Record<DirectoryBroker["platforms"][number], string> = { mt4: "MT4", mt5: "MT5", ctrader: "cTrader", api: "Direct" };

/** How each connection type is named when a broker can be reached more than one way. */
export const ROUTE_LABEL: Record<string, string> = { metaapi: "MetaTrader (through MetaApi)", ctrader: "cTrader" };

const GROUPS: Array<{ id: DirectoryBroker["group"]; title: string }> = [
  { id: "nigeria", title: "Popular in Nigeria" },
  { id: "worldwide", title: "Worldwide" },
];

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

function Tile({ title, detail, badges, onClick }: { title: string; detail?: string; badges?: string[]; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-full min-h-11 w-full flex-col justify-center gap-1 rounded-lg border border-zinc-800 px-3 py-2.5 text-left transition-colors hover:border-zinc-600 focus-visible:border-brand-300/60"
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[12.5px] font-medium text-zinc-100">{title}</span>
        {badges?.map((badge) => (
          <span key={badge} className="rounded border border-zinc-700/80 px-1 py-px font-mono text-[9px] leading-3 text-zinc-400">{badge}</span>
        ))}
      </span>
      {detail && <span className="text-[11px] leading-4 text-zinc-500">{detail}</span>}
    </button>
  );
}

/**
 * Step one of connecting: find your broker by name. Named brokers connect
 * through an existing connection type; "another broker" covers the rest.
 */
export function BrokerPicker({
  directory,
  catalog,
  onPickBroker,
  onPickOther,
  metatraderLogin = false,
}: {
  metatraderLogin?: boolean;
  directory: DirectoryBroker[];
  catalog: BrokerCatalogItem[];
  onPickBroker: (broker: DirectoryBroker) => void;
  onPickOther: (adapter: BrokerCatalogItem) => void;
}) {
  const [query, setQuery] = useState("");
  const search = normalise(query);
  const matches = useMemo(
    () => (search ? directory.filter((broker) => [broker.name, ...broker.aliases].some((name) => normalise(name).includes(search))) : directory),
    [directory, search],
  );
  const others = catalog.filter((item) => item.available && (item.id === "metaapi" || item.id === "ctrader"));

  return (
    <div className="mt-4 space-y-4">
      <label className="flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-950/80 px-2.5 focus-within:border-zinc-500">
        <Search size={14} className="shrink-0 text-zinc-500" aria-hidden="true" />
        <span className="sr-only">Search brokers</span>
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your broker, e.g. Exness"
          className="h-9 border-0 bg-transparent px-0 text-[13px] shadow-none focus-visible:ring-0"
        />
      </label>

      <div className="space-y-4 sm:max-h-[52vh] sm:overflow-y-auto sm:overscroll-contain sm:pr-1">
        {GROUPS.map((group) => {
          const brokers = matches.filter((broker) => broker.group === group.id);
          if (brokers.length === 0) return null;
          return (
            <section key={group.id} aria-label={group.title}>
              <h3 className="mb-2 font-mono text-[10px] font-medium tracking-[0.14em] text-zinc-500 uppercase">{group.title}</h3>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {brokers.map((broker) => (
                  <li key={broker.id}>
                    <Tile title={broker.name} badges={broker.platforms.map((platform) => PLATFORM_LABEL[platform])} onClick={() => onPickBroker(broker)} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        {matches.length === 0 && (
          <p className="rounded-md border border-dashed border-zinc-800 p-3 text-[11px] leading-5 text-zinc-400">
            “{query.trim()}” isn&apos;t listed. If it offers MetaTrader 4/5 or cTrader, connect it below.
          </p>
        )}

        {others.length > 0 && (
          <section aria-label="Another broker">
            <h3 className="mb-2 font-mono text-[10px] font-medium tracking-[0.14em] text-zinc-500 uppercase">Another broker</h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {others.map((item) => (
                <li key={item.id}>
                  <Tile
                    title={item.id === "metaapi" ? "Any MetaTrader 4 / 5 broker" : "Any cTrader broker"}
                    detail={item.id === "metaapi" ? (metatraderLogin ? "Most brokers. Connect with your MT login and server." : "Most brokers. Connects through MetaApi.") : "Connects with your own cTrader app."}
                    onClick={() => onPickOther(item)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
