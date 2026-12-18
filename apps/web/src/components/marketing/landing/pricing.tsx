"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import type { ComparisonRow } from "@/lib/billing/format";
import { formatPrice, PRO_PRICE, yearlySavingMonths, type Currency, type Interval } from "@/lib/launch/pricing";
import { WaitlistForm } from "../waitlist-form";
import styles from "./landing.module.css";

type Props = {
  /** Currencies offered to this visitor: naira only in Nigeria (Paystack), dollars elsewhere. */
  currencies: Currency[];
  signupOpen: boolean;
  /** Paid plans are live; otherwise the page says subscriptions open soon. */
  billingOn: boolean;
  trialDays: number;
  rows: ComparisonRow[];
  freeHighlights: string[];
  proHighlights: string[];
};

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (next: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-[var(--line-strong)] p-0.5">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={`rounded-md px-3.5 py-1.5 text-[13px] transition-colors ${value === id ? "bg-white/[0.1] text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-[14px] leading-snug text-[#c9ccd1]">
          <Check size={16} className="mt-0.5 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function PricingView({ currencies, signupOpen, billingOn, trialDays, rows, freeHighlights, proHighlights }: Props) {
  const [currency, setCurrency] = useState<Currency>(currencies[0]);
  const [interval, setInterval] = useState<Interval>("month");
  const price = PRO_PRICE[currency][interval];
  const saving = yearlySavingMonths(currency);

  return (
    <>
      <section className="mx-auto max-w-[1200px] px-5 pb-10 pt-32 text-center sm:px-8 sm:pt-40">
        <p className={styles.eyebrow}>/ Pricing</p>
        <h1 className={`${styles.display} mx-auto mt-5 max-w-[20ch] text-balance text-[clamp(2.2rem,5.4vw,4rem)]`}>
          <span className="block">Start free.</span>
          <span className="block">Upgrade when you need <span className={`${styles.serif} ${styles.gradientText} pr-[0.06em]`}>more.</span></span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-[var(--muted)]">
          Describe and test strategies on the free plan. Pro opens every market, the long history, live accounts and the full toolkit.
          {signupOpen ? ` Every new account starts with a ${trialDays}-day Pro trial.` : ""}
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Choice label="Billing period" value={interval} onChange={setInterval} options={[["month", "Monthly"], ["year", "Yearly"]]} />
          {currencies.length > 1 ? <Choice label="Currency" value={currency} onChange={setCurrency} options={[["usd", "USD"], ["ngn", "NGN"]]} /> : null}
        </div>
      </section>

      <section className="mx-auto grid max-w-[920px] gap-5 px-5 sm:px-8 md:grid-cols-2" aria-label="Plans">
        <article className="flex flex-col rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-7">
          <h2 className="text-[18px] font-semibold tracking-tight">Free</h2>
          <p className="mt-1 text-[13px] text-[var(--muted)]">To learn the tools and test your first ideas.</p>
          <p className="mt-6 flex items-baseline gap-1.5">
            <span className="text-[44px] font-semibold leading-none tracking-[-0.04em]">{formatPrice(currency, 0)}</span>
            <span className="text-[13px] text-[var(--dim)]">forever</span>
          </p>
          <p className="mt-2 h-4" aria-hidden="true" />
          <Link href={signupOpen ? "/signup" : "#waitlist"} className="mt-4 flex h-11 items-center justify-center rounded-lg border border-[var(--line-strong)] text-[14px] font-medium transition-colors hover:bg-white/[0.05]">
            {signupOpen ? "Start free" : "Join the waitlist"}
          </Link>
          <Bullets items={freeHighlights} />
        </article>

        <article className="relative flex flex-col rounded-2xl border border-[var(--lime)]/40 bg-[var(--panel)] p-7">
          <h2 className="text-[18px] font-semibold tracking-tight">Pro</h2>
          <p className="mt-1 text-[13px] text-[var(--muted)]">For traders running strategies for real.</p>
          <p className="mt-6 flex items-baseline gap-1.5">
            <span className="text-[44px] font-semibold leading-none tracking-[-0.04em]">{formatPrice(currency, price)}</span>
            <span className="text-[13px] text-[var(--dim)]">/ {interval === "month" ? "month" : "year"}</span>
          </p>
          <p className="mt-2 h-4 text-[12px] text-[var(--lime)]">{interval === "year" ? `Save ${saving} months compared with monthly` : ""}</p>
          <Link href={signupOpen ? "/signup" : "#waitlist"} className="mt-4 flex h-11 items-center justify-center rounded-lg bg-[var(--lime)] text-[14px] font-semibold text-[#0b0d07] transition-opacity hover:opacity-90">
            {signupOpen ? `Try Pro free for ${trialDays} days` : "Join the waitlist"}
          </Link>
          <Bullets items={proHighlights} />
        </article>
      </section>

      {signupOpen ? null : (
        <div id="waitlist" className="mx-auto mt-8 max-w-[920px] px-5 text-center sm:px-8">
          <p className="mb-3 text-[13.5px] text-[var(--muted)]">Registration is closed for now. Leave your email and we will tell you when it opens.</p>
          <WaitlistForm />
          <p className="mt-3 text-[12.5px] text-[var(--dim)]">Already have an account? <Link href="/login" className="underline">Sign in</Link></p>
        </div>
      )}

      <p className="mx-auto mt-6 max-w-[920px] px-5 text-center text-[12.5px] text-[var(--dim)] sm:px-8">
        {billingOn ? "Cancel any time. You keep Pro until the period you paid for ends." : "Subscriptions open soon. Until then every new account gets the Pro trial."} {currency === "ngn" ? "Pay by card or bank transfer through Paystack." : "Card payments by Stripe."}
      </p>

      <section className="mx-auto mt-20 max-w-[920px] px-5 sm:px-8" aria-labelledby="compare">
        <h2 id="compare" className="text-[22px] font-semibold tracking-tight">Compare plans</h2>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-[var(--line)]">
          <table className="w-full min-w-[560px] border-collapse text-left text-[13.5px] [&_td]:border-0 [&_td]:text-[13.5px] [&_th]:border-0 [&_th]:bg-transparent [&_th]:text-[13.5px] [&_th]:font-normal [&_th]:normal-case [&_th]:tracking-normal">
            <thead>
              <tr className="border-b border-[var(--line)] text-[13px] text-[var(--dim)]">
                <th scope="col" className="px-5 py-3"><span className="sr-only">Feature</span></th>
                <th scope="col" className="px-5 py-3 !font-medium">Free</th>
                <th scope="col" className="px-5 py-3 !font-medium text-[var(--lime)]">Pro</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-b border-[var(--line)] last:border-0">
                  <th scope="row" className="px-5 py-3 text-[var(--text)]">{row.label}</th>
                  <td className="px-5 py-3 text-[var(--muted)]">{row.free}</td>
                  <td className="px-5 py-3 text-[#c9ccd1]">{row.pro}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-[12px] leading-relaxed text-[var(--dim)]">
          Trading carries a real risk of loss. Test results describe the past and are not a promise. CorraTrade is not financial advice.
        </p>
      </section>
      <div className="h-24 sm:h-32" />
    </>
  );
}
