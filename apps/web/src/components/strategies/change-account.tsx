"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { LIVE_TRADING_AGREEMENT } from "@trademind/shared/execution/agreement";
import { brokersApi, type ConnectionView } from "@/lib/client/brokers-api";
import type { DeploymentChange } from "@/lib/client/strategies-api";
import type { BrokerLimits } from "./limits-fields";
import { Button } from "../ui/button";

const accountLine = (connection: ConnectionView) =>
  `${connection.label} · ${connection.environment === "live" ? "LIVE" : "practice"} · ${connection.accountCurrency}`;

/**
 * The broker account a running strategy trades on, and a way to move it to
 * another connected account. Trades already open stay on the old account,
 * where they are still managed and closed; new orders go to the new one.
 */
export function ChangeAccount({
  currentId,
  paused,
  instruments,
  limits,
  busy,
  hidden,
  onEditingChange,
  onChange,
}: {
  currentId: string | null;
  /** The strategy is paused: moving does not restart it. */
  paused: boolean;
  instruments: string[];
  limits: BrokerLimits;
  busy: boolean;
  /** Hides the button (another edit is open). */
  hidden: boolean;
  onEditingChange: (editing: boolean) => void;
  onChange: (change: DeploymentChange) => Promise<boolean>;
}) {
  const [connections, setConnections] = useState<ConnectionView[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState("");
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    brokersApi.overview().then((result) => setConnections(result.connections), () => setConnections([]));
  }, []);
  useEffect(() => onEditingChange(editing), [editing, onEditingChange]);

  const current = connections?.find((item) => item.id === currentId) ?? null;
  const others = (connections ?? []).filter((item) => item.id !== currentId && item.status === "active");
  const chosen = others.find((item) => item.id === choice) ?? null;
  const unavailable = chosen ? instruments.filter((symbol) => !chosen.symbolMap[symbol]) : [];
  const needsAgreement = chosen?.environment === "live";

  function open() {
    setChoice(others[0]?.id ?? "");
    setAgreed(false);
    setEditing(true);
  }

  async function save() {
    if (!chosen) return;
    const done = await onChange({
      action: "set_mode",
      mode: "broker",
      brokerConnectionId: chosen.id,
      limits,
      ...(needsAgreement ? { acceptLiveAgreement: agreed } : {}),
    });
    if (done) setEditing(false);
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-zinc-400">
          Account: <span className="text-zinc-200">{connections === null ? "…" : current ? accountLine(current) : "no longer connected"}</span>
        </p>
        {!editing && !hidden && others.length > 0 && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={open}>
            <ArrowLeftRight size={13} aria-hidden="true" /> Change account
          </Button>
        )}
      </div>

      {editing && (
        <form
          className="mt-3 space-y-3 rounded-md border border-zinc-800 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="block text-[11px] text-zinc-400">
            Move this strategy to
            <select
              value={choice}
              onChange={(event) => {
                setChoice(event.target.value);
                setAgreed(false);
              }}
              disabled={busy}
              className="mt-1 h-9 w-full rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100"
            >
              {others.map((item) => (
                <option key={item.id} value={item.id}>{accountLine(item)}</option>
              ))}
            </select>
          </label>
          <p className="text-[11px] leading-5 text-zinc-400">
            New orders go to the new account, sized from its balance and currency, with the same limits. Trades already open stay on
            {current ? ` ${current.label}` : " the old account"}, where they are still managed and closed.
          </p>
          {paused && (
            <p className="text-[11px] leading-5 text-zinc-300">The strategy is paused and stays paused after the move. Press Resume when you are ready for it to trade on the new account.</p>
          )}
          {unavailable.length > 0 && (
            <p className="text-[11px] text-amber-200">Not available on that account: {unavailable.join(", ")}. Signals on these markets will be skipped.</p>
          )}
          {needsAgreement && (
            <label className="flex items-start gap-2 rounded-md border border-rose-400/30 bg-rose-950/20 p-2.5 text-[11px] leading-5 text-rose-100">
              <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-1 accent-rose-300" />
              <span>{LIVE_TRADING_AGREEMENT}</span>
            </label>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={busy || !chosen || (needsAgreement && !agreed)}>
              {busy ? "Moving…" : "Move strategy"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
