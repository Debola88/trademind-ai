"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Info } from "lucide-react";
import { AdminHeading, useAdminApi } from "./admin-shell";
import { Section, Stat } from "./admin-format";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Overview = {
  users: { total: number; newToday: number; new7: number; new30: number; pro: number; comp: number; trial: number; staff: number };
  active: { dau: number; wau: number; mau: number };
  strategies: { saved: number; tests_today: number; tests_30: number; running_signals: number; running_paper: number; running_broker: number };
  trading: { orders_today: number; open_positions: number; failed_today: number; halted_users: number };
  community: { open_reports: number; messages_7: number };
  attention: Array<{ level: "warn" | "info"; text: string; link?: string }>;
  daily: Array<{ day: string; active: number; signups: number }>;
  activation?: { days: number; steps: Array<{ step: string; count: number }>; username: number };
};

/** "1 test", "2 tests". */
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Thirty daily bars, labelled for screen readers. */
function Bars({ data, field, label }: { data: Overview["daily"]; field: "active" | "signups"; label: string }) {
  const max = Math.max(1, ...data.map((item) => item[field]));
  const empty = data.every((item) => item[field] === 0);
  return (
    <figure>
      <figcaption className="mb-2 text-[11px] text-zinc-500">{label}, last 30 days</figcaption>
      {empty ? (
        <p className="grid h-24 place-items-center rounded-md border border-dashed border-zinc-800 text-[11px] text-zinc-500">Nothing in the last 30 days yet.</p>
      ) : (
      <div className="flex h-24 items-end gap-[3px]" role="img" aria-label={`${label}: ${data.map((item) => `${item.day} ${item[field]}`).join(", ")}`}>
        {data.map((item) => (
          <div key={item.day} className="group relative flex-1">
            <div className="rounded-t-sm bg-brand-300/70 group-hover:bg-brand-200" style={{ height: `${Math.max(2, (item[field] / max) * 96)}px` }} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-100 group-hover:block">
              {item.day.slice(5)}: {item[field]}
            </span>
          </div>
        ))}
      </div>
      )}
    </figure>
  );
}

export function OverviewPage() {
  const call = useAdminApi();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  useErrorToast(error);
  useEffect(() => {
    call<Overview>("/api/admin/overview").then(setData, (cause) => setError(cause instanceof Error ? cause.message : "The overview could not be loaded."));
  }, [call]);

  return (
    <div className="space-y-4">
      <AdminHeading title="Overview" description="What is happening in CorraTrade right now. Active users are people who had the app open on a day." />
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-zinc-900/50" />}
      {data && (
        <>
          {data.attention.length > 0 && (
            <Section title="Needs attention">
              <ul className="space-y-1.5">
                {data.attention.map((item, index) => (
                  <li key={index} className="flex items-start gap-2 text-[12px]">
                    {item.level === "warn" ? <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" aria-hidden="true" /> : <Info size={14} className="mt-0.5 shrink-0 text-zinc-400" aria-hidden="true" />}
                    {item.link ? <Link href={item.link} className="text-zinc-200 hover:underline">{item.text}</Link> : <span className="text-zinc-200">{item.text}</span>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Users" value={data.users.total} foot={`+${data.users.newToday} today · +${data.users.new7} this week · +${data.users.new30} in 30 days`} />
            <Stat label="Active today" value={data.active.dau} foot={`${data.active.wau} this week · ${data.active.mau} in 30 days`} />
            <Stat label="Pro" value={data.users.pro + data.users.comp} foot={`${data.users.pro} Pro · ${data.users.comp} free Pro · ${data.users.trial} on trial`} />
            <Stat label="Staff" value={data.users.staff} />
            <Stat label="Saved strategies" value={data.strategies.saved} foot={`${plural(data.strategies.tests_today, "test")} today · ${data.strategies.tests_30} in 30 days`} />
            <Stat label="Strategies running" value={data.strategies.running_signals + data.strategies.running_paper + data.strategies.running_broker} foot={`${data.strategies.running_signals} signals · ${data.strategies.running_paper} paper · ${data.strategies.running_broker} broker`} />
            <Stat label="Broker orders today" value={data.trading.orders_today} foot={`${data.trading.open_positions} open · ${data.trading.failed_today} failed (24 h) · ${plural(data.trading.halted_users, "kill switch", "kill switches")} on`} />
            <Stat label="Community" value={data.community.messages_7} foot={`messages this week · ${plural(data.community.open_reports, "open report")}`} />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <Section title="Active users"><Bars data={data.daily} field="active" label="People who used the app" /></Section>
            <Section title="Sign-ups"><Bars data={data.daily} field="signups" label="New accounts" /></Section>
          </div>
          {data.activation && <Activation funnel={data.activation} />}
        </>
      )}
    </div>
  );
}

/** How far people who signed up recently got: each bar is a share of everyone who signed up. */
function Activation({ funnel }: { funnel: NonNullable<Overview["activation"]> }) {
  const total = funnel.steps[0]?.count ?? 0;
  return (
    <Section title={`Activation: people who signed up in the last ${funnel.days} days`}>
      {total === 0 ? (
        <p className="text-[12px] text-zinc-500">Nobody signed up in this period.</p>
      ) : (
        <ol className="space-y-1.5">
          {funnel.steps.map((row, index) => {
            const share = total ? row.count / total : 0;
            const previous = index > 0 ? funnel.steps[index - 1].count : null;
            return (
              <li key={row.step} className="grid grid-cols-[minmax(6.5rem,9rem)_minmax(2rem,1fr)_auto] items-center gap-3 text-[12px]">
                <span className="text-zinc-300">{row.step}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-zinc-900" aria-hidden="true"><span className="block h-full rounded-full bg-brand-300/70" style={{ width: `${Math.max(share * 100, row.count ? 2 : 0)}%` }} /></span>
                <span
                  className="whitespace-nowrap text-right font-mono text-zinc-400"
                  title={`${row.count} of ${total} people (${Math.round(share * 100)}%)${previous ? `; ${Math.round((row.count / previous) * 100)}% of the step before` : ""}`}
                >
                  {row.count} · {Math.round(share * 100)}%{previous ? <span className="text-zinc-600"> · {Math.round((row.count / previous) * 100)}% of prev.</span> : null}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-2 text-[11px] text-zinc-500">{funnel.username} of them chose a community username. Staff accounts are left out.</p>
    </Section>
  );
}
