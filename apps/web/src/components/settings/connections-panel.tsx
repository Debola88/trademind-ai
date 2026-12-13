"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Plug } from "lucide-react";
import { brokersApi, type BrokerAccountChoice, type BrokerCatalogItem, type BrokersOverview, type DirectoryBroker } from "@/lib/client/brokers-api";
import { BrokerPicker, ROUTE_LABEL } from "./broker-picker";
import { MetaTraderLoginForm } from "./metatrader-login-form";
import { relativeTime } from "@/lib/client/format";
import { Button, cn } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { StatusPill } from "../ui/status-pill";
import { PanelTitle } from "../pages/shared";
import { useConfirm } from "../ui/confirm-dialog";
import { useErrorToast } from "@/lib/client/use-error-toast";

const RETURN_MESSAGES: Record<string, string> = {
  ctrader_denied: "cTrader access was not granted.",
  ctrader_no_accounts: "cTrader found no accounts of that type.",
  ctrader_failed: "cTrader could not be connected. Try again.",
  ctrader_unconfigured: "One-click cTrader sign-in is not set up here. Connect with your own cTrader app instead.",
  live_unavailable: "Live accounts cannot be connected yet.",
};

function ConnectDialog({ overview, onClose, onConnected }: { overview: BrokersOverview; onClose: () => void; onConnected: (message: string) => void }) {
  /** The connection type (adapter) being filled in. */
  const [broker, setBroker] = useState<BrokerCatalogItem | null>(null);
  /** The named broker chosen from the list, if any (null for "another broker"). */
  const [named, setNamed] = useState<DirectoryBroker | null>(null);
  const [environment, setEnvironment] = useState<"practice" | "live">("practice");
  const [values, setValues] = useState<Record<string, string>>({});
  // With the one-click sign-in available, the form for a trader's own app is
  // offered as an alternative; without it, the form is the only way in.
  // For MetaTrader, the same switch means "use my own MetaApi token" instead of the login form (Pro only).
  const [ownApp, setOwnApp] = useState(false);
  /** MetaTrader with just the MT login, when the site has its own MetaApi. */
  const loginMode = broker?.id === "metaapi" && Boolean(overview.metatraderLogin) && !ownApp;
  /** MetaTrader of any kind (login or own token) is Pro: Free accounts see an upgrade prompt instead of a form. */
  const mtLocked = broker?.id === "metaapi" && overview.metatraderLoginAllowed === false;
  const [loginBusy, setLoginBusy] = useState(false);
  const showForm = Boolean(broker) && !loginMode && (!broker?.oauth || ownApp);
  const [accounts, setAccounts] = useState<BrokerAccountChoice[] | null>(null);
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useErrorToast(error);

  const liveAllowed = overview.liveEnabled && overview.plan === "pro";
  const adapterFor = (id: string) => overview.brokers.find((item) => item.id === id && item.available) ?? null;
  // A named broker offers only the connection types that are available here.
  const routes = named ? named.routes.filter((id) => adapterFor(id)) : [];
  const steps = named && broker ? named.steps[broker.id] : undefined;

  function pickNamed(item: DirectoryBroker) {
    // With MetaTrader login on, that is the easiest way in, so it comes first (not for Free, who cannot use it).
    const order = overview.metatraderLogin && overview.metatraderLoginAllowed !== false ?[...item.routes].sort((a, b) => Number(b === "metaapi") - Number(a === "metaapi")) : item.routes;
    const first = order.map(adapterFor).find(Boolean) ?? null;
    if (!first) return;
    setNamed(item);
    setBroker(first);
    if (!first.environments.includes(environment)) setEnvironment(first.environments[0]);
  }

  /** Switching between MetaTrader and cTrader for the same broker starts the form afresh. */
  function pickRoute(id: string) {
    const next = adapterFor(id);
    if (!next || next.id === broker?.id) return;
    setBroker(next);
    setValues({});
    setAccounts(null);
    setError("");
    setOwnApp(false);
  }
  const credentials = () => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));

  async function check() {
    if (!broker) return;
    setBusy(true);
    setError("");
    try {
      const result = await brokersApi.accounts({ broker: broker.id, environment, credentials: credentials() });
      setAccounts(result.accounts);
      setAccountId(result.accounts[0]?.id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The details could not be checked.");
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    if (!broker || !accountId) return;
    setBusy(true);
    setError("");
    try {
      const result = await brokersApi.connect({ broker: broker.id, environment, credentials: credentials(), accountId, directoryId: named?.id });
      onConnected(`${result.connection.label} is connected. ${result.marketsFound} markets are available on it.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The account could not be connected.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-160">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{named ? `Connect ${named.name}` : broker ? `Connect ${broker.name}` : "Connect a broker"}</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            Your details are encrypted and only used to place, manage and read the orders your strategies make. Connect a practice (demo) or a live account.
          </DialogDescription>
        </DialogHeader>

        {!broker ? (
          <BrokerPicker metatraderLogin={Boolean(overview.metatraderLogin)} directory={overview.directory ?? []} catalog={overview.brokers} onPickBroker={pickNamed} onPickOther={(item) => { setNamed(null); setBroker(item); }} />
        ) : (
          <div className="mt-4 space-y-4">
            {routes.length > 1 && (
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-1 text-[11px] text-zinc-400">Connect through</legend>
                {routes.map((id) => (
                  <label key={id} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-[11px]", broker.id === id ? "border-brand-300/50 text-zinc-100" : "border-zinc-800 text-zinc-400")}>
                    <input type="radio" className="sr-only" checked={broker.id === id} disabled={loginBusy} onChange={() => pickRoute(id)} />
                    {id === "metaapi" && overview.metatraderLogin ? "MetaTrader login" : (ROUTE_LABEL[id] ?? adapterFor(id)?.name ?? id)}
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-1 text-[11px] text-zinc-400">Account type</legend>
              {(["practice", "live"] as const).filter((item) => broker.environments.includes(item)).map((item) => (
                <label key={item} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-[11px]", environment === item ? "border-brand-300/50 text-zinc-100" : "border-zinc-800 text-zinc-400", item === "live" && !liveAllowed && "cursor-not-allowed opacity-50")}>
                  <input type="radio" className="sr-only" checked={environment === item} disabled={loginBusy || (item === "live" && !liveAllowed)} onChange={() => { setEnvironment(item); setAccounts(null); }} />
                  {item === "practice" ? "Practice (demo money)" : "Live (real money)"}
                </label>
              ))}
            </fieldset>
            {!liveAllowed && <p className="-mt-2 text-[10px] text-zinc-500">Live accounts need the Pro plan{overview.liveEnabled ? "" : " and are not switched on yet"}.</p>}

            {mtLocked ? (
              <div className="rounded-md border border-zinc-800 p-3 text-[11px] leading-5 text-zinc-300">
                Connecting MetaTrader is part of <strong className="text-zinc-100">Pro</strong>.
                <a href="/billing" className="primary-button mt-3 inline-flex">Upgrade to Pro</a>
              </div>
            ) : broker.oauth && !ownApp ? (
              <div className="rounded-md border border-zinc-800 p-3 text-[11px] leading-5 text-zinc-300">
                cTrader signs you in on its own site and asks which accounts CorraTrade may trade.
                <a href={`/api/brokers/ctrader/start?environment=${environment}`} className="primary-button mt-3 inline-flex">
                  Continue to cTrader <ExternalLink size={12} aria-hidden="true" />
                </a>
                <button type="button" onClick={() => setOwnApp(true)} className="mt-3 block text-[11px] text-brand-300 hover:underline">
                  Use my own cTrader app instead
                </button>
              </div>
            ) : loginMode ? (
              <>
                {named?.note && <p className="rounded-md border border-amber-400/20 bg-amber-950/10 p-2.5 text-[11px] leading-5 text-amber-200/90">{named.note}</p>}
                <MetaTraderLoginForm environment={environment} named={named} onBusyChange={setLoginBusy} onConnected={onConnected} />
                {!loginBusy && (
                  <button type="button" onClick={() => setOwnApp(true)} className="block text-[11px] text-brand-300 hover:underline">
                    I have my own MetaApi account: connect with its token instead
                  </button>
                )}
              </>
            ) : (
              <>
                {named && steps && (
                  <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-3">
                    <p className="text-[11px] font-medium text-zinc-200">How to connect {named.name}</p>
                    <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[11px] leading-5 text-zinc-400 marker:text-zinc-500">
                      {steps.map((step) => <li key={step}>{step}</li>)}
                    </ol>
                    {named.note && <p className="mt-2 text-[11px] leading-5 text-amber-200/90">{named.note}</p>}
                  </div>
                )}
                {broker.fields.map((field) => (
                  <label key={field.name} className="block text-[11px] text-zinc-300">
                    {field.label}{field.optional ? <span className="text-zinc-500"> (optional)</span> : null}
                    <Input
                      type={field.secret ? "password" : "text"}
                      autoComplete="off"
                      value={values[field.name] ?? ""}
                      onChange={(event) => { setValues((current) => ({ ...current, [field.name]: event.target.value })); setAccounts(null); }}
                      className="mt-1 h-8 font-mono text-xs"
                    />
                    <span className="mt-1 block text-[10px] leading-4 text-zinc-500">{field.help}</span>
                  </label>
                ))}
                {accounts && (
                  <fieldset className="space-y-1.5">
                    <legend className="mb-1 text-[11px] text-zinc-400">Account to trade</legend>
                    {accounts.map((account) => (
                      <label key={account.id} className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-zinc-800 px-3 py-2 text-[11px]">
                        <span className="flex items-center gap-2">
                          <input type="radio" checked={accountId === account.id} onChange={() => setAccountId(account.id)} className="accent-brand-300" />
                          <span className="text-zinc-200">{account.label}</span>
                        </span>
                        <span className="font-mono tabular-nums text-zinc-400">{account.balance.toLocaleString("en-US", { maximumFractionDigits: 2 })} {account.currency}</span>
                      </label>
                    ))}
                  </fieldset>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter className="mt-5">
          {broker ? <Button variant="ghost" size="sm" onClick={() => { setBroker(null); setNamed(null); setAccounts(null); setError(""); setOwnApp(false); setValues({}); }} disabled={busy || loginBusy}>Back</Button> : <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>}
          {showForm && (accounts ? (
            <Button size="sm" disabled={busy || !accountId} onClick={() => void connect()}>{busy ? "Connecting…" : "Connect this account"}</Button>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => void check()}>{busy ? "Checking…" : "Check details"}</Button>
          ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Settings → Connections: broker accounts strategies can trade. */
export function ConnectionsPanel() {
  const [confirm, confirmDialog] = useConfirm();
  const [overview, setOverview] = useState<BrokersOverview | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [message, setMessage] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await brokersApi.overview());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Broker connections could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const failure = params.get("broker_error");
    if (failure) setError(RETURN_MESSAGES[failure] ?? "The broker could not be connected.");
    if (params.get("broker_connected")) setMessage(`cTrader is connected (${params.get("accounts") ?? 1} account${params.get("accounts") === "1" ? "" : "s"}).`);
  }, [load]);

  async function recheck(id: string) {
    setBusy(id);
    setError("");
    setMessage("");
    try {
      const result = await brokersApi.recheckMarkets(id);
      const described = result.changes.map((change) =>
        change.to === null ? `${change.market} no longer available` : change.from === null ? `${change.market} added (${change.to})` : `${change.market} now ${change.to} (was ${change.from})`,
      );
      setMessage(`${result.marketsFound} markets available.${described.length ? ` ${described.join("; ")}.` : " Nothing changed."}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The markets could not be checked.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (!(await confirm({ title: "Disconnect this broker account?", body: "Strategies trading on it are paused. An account with open positions cannot be disconnected until they are closed.", confirmLabel: "Disconnect", tone: "danger" }))) return;
    setBusy(id);
    try {
      await brokersApi.disconnect(id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The connection could not be removed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel" id="connections" aria-label="Broker connections">
      {confirmDialog}
      <PanelTitle
        title="Broker connections"
        subtitle="Accounts your strategies can place orders on"
        action={overview && <Button size="sm" variant="secondary" onClick={() => setConnecting(true)}><Plug size={13} aria-hidden="true" /> Connect a broker</Button>}
      />
      {message && <p className="mt-2 text-[11px] text-emerald-200" role="status">{message}</p>}
      {!overview && !error && <div className="mt-3 h-16 animate-pulse rounded-md bg-zinc-800/40" aria-label="Loading" />}
      {overview && overview.connections.length === 0 && (
        <p className="mt-3 text-[11px] leading-5 text-zinc-400">No broker is connected. Connect a practice (demo) account, or a live account on Pro, to let a tested strategy place orders.</p>
      )}
      {overview && overview.connections.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-800">
          {overview.connections.map((connection) => (
            <li key={connection.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-[12px] text-zinc-100">
                  {connection.label}
                  <StatusPill tone={connection.environment === "live" ? "warning" : "neutral"} dot={false}>{connection.environment === "live" ? "Live" : "Practice"}</StatusPill>
                  {connection.status === "error" && <StatusPill tone="negative">Needs attention</StatusPill>}
                </span>
                <span className="block text-[10px] text-zinc-500">
                  {connection.accountCurrency} · {Object.keys(connection.symbolMap).length} markets · checked {relativeTime(connection.lastVerifiedAt)}
                  {connection.lastError ? ` · ${connection.lastError}` : ""}
                </span>
              </span>
              <span className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" disabled={busy === connection.id} onClick={() => void recheck(connection.id)}>
                  {busy === connection.id ? "Checking…" : "Check markets again"}
                </Button>
                <Button variant="ghost" size="sm" className="text-rose-200" disabled={busy === connection.id} onClick={() => void remove(connection.id)}>Disconnect</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {connecting && overview && (
        <ConnectDialog
          overview={overview}
          onClose={() => setConnecting(false)}
          onConnected={(text) => {
            setConnecting(false);
            setMessage(text);
            void load();
          }}
        />
      )}
    </section>
  );
}
