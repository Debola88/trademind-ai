"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { brokersApi, type DirectoryBroker } from "@/lib/client/brokers-api";
import { ApiError } from "@/lib/client/http";
import { Button, cn } from "../ui/button";
import { Input } from "../ui/input";

type Platform = "mt4" | "mt5";

type Phase =
  | { name: "form" }
  | { name: "adding"; waitSeconds?: number }
  | { name: "starting"; accountId: string; message: string; since: number }
  | { name: "slow"; accountId: string }
  | { name: "finishing"; accountId: string };

/** How long to wait for MetaApi to start the account and reach the broker before asking the trader. */
const PATIENCE_MS = 4 * 60_000;
const POLL_MS = 4_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Connect a MetaTrader 4/5 account with just its login, password and server.
 * CorraTrade adds it to its own MetaApi account; the password is passed on
 * once and not stored. Leaving before it finishes removes the account again.
 */
export function MetaTraderLoginForm({
  environment,
  named,
  onBusyChange,
  onConnected,
}: {
  environment: "practice" | "live";
  named: DirectoryBroker | null;
  onBusyChange: (busy: boolean) => void;
  onConnected: (message: string) => void;
}) {
  const platforms: Platform[] = named ? named.platforms.filter((item): item is Platform => item === "mt4" || item === "mt5") : ["mt5", "mt4"];
  const [platform, setPlatform] = useState<Platform>(platforms.includes("mt5") ? "mt5" : platforms[0] ?? "mt5");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState("");
  const [servers, setServers] = useState<string[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>({ name: "form" });
  const [error, setError] = useState("");

  // The account being connected, for removal if the trader leaves before it finishes.
  const pending = useRef<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (pending.current) void brokersApi.cancelMetaTrader(pending.current).catch(() => {});
      pending.current = null;
    };
  }, []);

  const busy = phase.name !== "form";
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);

  // Server suggestions: what the trader typed, or the broker's name before they type.
  useEffect(() => {
    const query = server.trim() || named?.name || "";
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      brokersApi.metaTraderServers(platform, query, controller.signal).then((result) => setServers(result.servers), () => {});
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [server, platform, named]);

  /** Polls until the account is ready, then turns it into a connection. */
  async function follow(accountId: string) {
    const since = Date.now();
    let blips = 0;
    while (alive.current) {
      let status;
      try {
        status = await brokersApi.metaTraderStatus(accountId);
        blips = 0;
      } catch (cause) {
        // A dropped connection or a busy moment is retried a few times before giving up.
        const transient = cause instanceof ApiError && (cause.status === 0 || cause.status === 429 || cause.status >= 500);
        if (!transient || (blips += 1) > 3) throw cause;
        await wait(POLL_MS);
        continue;
      }
      if (!alive.current) return;
      if (status.status === "ready") {
        setPhase({ name: "finishing", accountId });
        const result = await brokersApi.finishMetaTrader(accountId, { environment, directoryId: named?.id });
        pending.current = null;
        onConnected(`${result.connection.label} is connected. ${result.marketsFound} markets are available on it.`);
        return;
      }
      if (Date.now() - since > PATIENCE_MS) {
        setPhase({ name: "slow", accountId });
        return;
      }
      setPhase({
        name: "starting",
        accountId,
        since,
        message: status.status === "deploying" ? "Starting your MetaTrader connection…" : `Signing in to ${server.trim()}…`,
      });
      await wait(POLL_MS);
    }
  }

  async function run(work: () => Promise<void>) {
    setError("");
    setSuggested([]);
    try {
      await work();
    } catch (cause) {
      if (!alive.current) return;
      // A cent account was removed already. Anything else stays pending: connecting again
      // with the same details picks it up, and leaving removes it.
      if (cause instanceof ApiError && cause.code === "cent") pending.current = null;
      setError(cause instanceof Error ? cause.message : "The account could not be connected.");
      const body = cause instanceof ApiError ? (cause.body as { servers?: unknown } | undefined) : undefined;
      if (Array.isArray(body?.servers)) setSuggested(body.servers.filter((item): item is string => typeof item === "string"));
      setPhase({ name: "form" });
    }
  }

  function submit() {
    void run(async () => {
      let transactionId: string | undefined;
      setPhase({ name: "adding" });
      // MetaApi may need a minute to detect a new broker's settings; it answers
      // "try again" and the same request is repeated with the same id.
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const result = await brokersApi.startMetaTrader({ platform, server: server.trim(), login: login.trim(), password, environment, transactionId, directoryId: named?.id });
        if (!alive.current) {
          // The dialog closed while MetaApi was adding it: remove it rather than leave it on the bill.
          if (result.status === "created") void brokersApi.cancelMetaTrader(result.accountId).catch(() => {});
          return;
        }
        if (result.status === "created") {
          pending.current = result.accountId;
          setPassword("");
          await follow(result.accountId);
          return;
        }
        transactionId = result.transactionId;
        setPhase({ name: "adding", waitSeconds: result.retryAfterSeconds });
        await wait(result.retryAfterSeconds * 1000);
        if (!alive.current) return;
      }
      throw new Error("Your broker's settings are taking unusually long to detect. Try again in a few minutes.");
    });
  }

  async function giveUp(accountId: string) {
    pending.current = null;
    setPhase({ name: "form" });
    await brokersApi.cancelMetaTrader(accountId).catch(() => {});
  }

  const ready = login.trim().length >= 3 && password.length > 0 && server.trim().length > 0;

  if (phase.name !== "form") {
    const text =
      phase.name === "adding"
        ? phase.waitSeconds
          ? `${named?.name ?? "Your broker"}'s settings are being detected. This can take about ${phase.waitSeconds} seconds the first time…`
          : "Checking your details with the broker…"
        : phase.name === "starting"
          ? phase.message
          : phase.name === "finishing"
            ? "Connected. Finding the markets on this account…"
            : "This is taking longer than usual.";
    return (
      <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-4" role="status" aria-live="polite">
        <p className="flex items-start gap-2 text-[12px] leading-5 text-zinc-200">
          {phase.name === "slow" ? null : phase.name === "finishing" ? (
            <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />
          ) : (
            <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin text-brand-300" aria-hidden="true" />
          )}
          {text}
        </p>
        <p className="mt-1 pl-6 text-[11px] leading-5 text-zinc-500">
          {phase.name === "slow"
            ? "MetaTrader has not finished signing in. Brokers' servers are sometimes slow. Keep waiting, or cancel and check the login, password and server name."
            : "Usually under a minute. Keep this window open."}
        </p>
        {phase.name === "slow" && (
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => void giveUp(phase.accountId)}>Cancel</Button>
            <Button size="sm" onClick={() => void run(() => follow(phase.accountId))}>Keep waiting</Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) submit();
      }}
    >
      {platforms.length > 1 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-[11px] text-zinc-400">Platform</legend>
          {platforms.map((item) => (
            <label key={item} className={cn("flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-[11px]", platform === item ? "border-brand-300/50 text-zinc-100" : "border-zinc-800 text-zinc-400")}>
              <input type="radio" className="sr-only" checked={platform === item} onChange={() => setPlatform(item)} />
              {item === "mt5" ? "MetaTrader 5" : "MetaTrader 4"}
            </label>
          ))}
        </fieldset>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[11px] text-zinc-300">
          Login
          <Input inputMode="numeric" autoComplete="off" value={login} onChange={(event) => setLogin(event.target.value.replace(/\D/g, ""))} placeholder="e.g. 81234567" className="mt-1 h-9 font-mono text-[13px]" />
        </label>
        <label className="block text-[11px] text-zinc-300">
          Trading password
          <Input type="password" autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 h-9 font-mono text-[13px]" />
        </label>
      </div>
      <p className="-mt-1 text-[10px] leading-4 text-zinc-500">
        Use the main (master) password, not the read-only investor password. It is passed to MetaApi to sign in and is not stored by CorraTrade.
      </p>

      <label className="block text-[11px] text-zinc-300">
        Server
        <Input
          list="metatrader-servers"
          autoComplete="off"
          value={server}
          onChange={(event) => setServer(event.target.value)}
          placeholder={named ? `e.g. ${named.name}-MT5Trial` : "As your broker shows it"}
          className="mt-1 h-9 font-mono text-[13px]"
        />
        <datalist id="metatrader-servers">
          {servers.map((item) => <option key={item} value={item} />)}
        </datalist>
        <span className="mt-1 block text-[10px] leading-4 text-zinc-500">Shown in your broker&apos;s account area and in MetaTrader&apos;s login window. Start typing to see matching servers.</span>
      </label>

      {error && <p className="text-[11px] leading-5 text-rose-300" role="alert">{error}</p>}
      {suggested.length > 0 && (
        <div>
          <p className="text-[11px] text-zinc-400">Did you mean:</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {suggested.map((item) => (
              <button key={item} type="button" onClick={() => { setServer(item); setSuggested([]); setError(""); }} className="rounded-full border border-zinc-700 px-2.5 py-1 font-mono text-[11px] text-zinc-200 hover:border-zinc-500">
                {item}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={!ready}>Connect account</Button>
      </div>
    </form>
  );
}
