"use client";

import { formatPrice, PRO_PRICE } from "@/lib/launch/pricing";
import { BRAND_NAME } from "@trademind/shared/brand";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { billingApi } from "@/lib/billing/api";
import { useFeatures } from "@/lib/client/use-features";
import { useErrorToast } from "@/lib/client/use-error-toast";
import { comparisonRows, describePlan, formatDate, formatMoney, type BillingView } from "@/lib/billing/format";
import { PanelTitle } from "./shared";
import { StackTable } from "../ui/stack-table";

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : "Something went wrong.");

// After paying, the provider confirms by webhook a few seconds later.
const CONFIRM_POLL_MS = 3000;
const CONFIRM_POLL_LIMIT = 20;

export function BillingPage() {
  const features = useFeatures();
  const [view, setView] = useState<BillingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"stripe" | "paystack" | "portal" | "cancel" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useErrorToast(error);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [yearly, setYearly] = useState(false);
  const [waitingForPayment, setWaitingForPayment] = useState(false);
  const polls = useRef(0);

  async function load() {
    try {
      const next = await billingApi.get();
      setView(next);
      setError(null);
      return next;
    } catch (cause) {
      setError(messageOf(cause));
      return null;
    }
  }

  useEffect(() => {
    const checkout = new URLSearchParams(window.location.search).get("checkout");
    void load().then((next) => {
      if (checkout === "cancelled") setNotice("Checkout was cancelled. You have not been charged.");
      if (checkout === "success" && next && next.plan !== "pro") setWaitingForPayment(true);
      if (checkout === "success" && next?.plan === "pro") setNotice("Thank you. Your Pro plan is active.");
    });
    if (checkout) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  // Wait for the confirmation to arrive after a payment.
  useEffect(() => {
    if (!waitingForPayment) return;
    const timer = setInterval(() => {
      polls.current += 1;
      void load().then((next) => {
        if (next?.plan === "pro") {
          setWaitingForPayment(false);
          setNotice("Thank you. Your Pro plan is active.");
        } else if (polls.current >= CONFIRM_POLL_LIMIT) {
          setWaitingForPayment(false);
          setNotice(
            "Your payment is taking longer than usual to confirm. If you were charged, it will appear here shortly; refresh in a few minutes or contact support.",
          );
        }
      });
    }, CONFIRM_POLL_MS);
    return () => clearInterval(timer);
  }, [waitingForPayment]);

  async function goTo(kind: "stripe" | "paystack" | "portal") {
    const chosen = yearly && kind !== "portal" && view?.annual?.[kind] ? "year" : "month";
    setBusy(kind);
    setError(null);
    try {
      const { url } = kind === "portal" ? await billingApi.portal() : await billingApi.checkout(kind, chosen);
      window.location.assign(url);
    } catch (cause) {
      setError(messageOf(cause));
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy("cancel");
    setError(null);
    try {
      const result = await billingApi.cancel();
      setNotice(result.message ?? "Your subscription will not renew.");
      setConfirmingCancel(false);
      await load();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(null);
    }
  }

  const subscription = view?.subscription;
  const paying = view?.source === "subscription" && subscription?.entitled === true;
  const canUpgrade = view?.plan === "free";
  const yearlyOffered = Boolean(view?.annual?.stripe || view?.annual?.paystack);
  const anyProvider = view ? view.providers.stripe || view.providers.paystack : false;

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle title="Plan & billing" subtitle="Your plan decides which markets, charts, history and tests you can use." />
        {notice && (
          <p role="status" className="micro-disclaimer green">
            {notice}
          </p>
        )}
        {view === null && !error && <p className="micro-disclaimer">Loading…</p>}
        {waitingForPayment && (
          <p role="status" className="micro-disclaimer">
            <LoaderCircle className="mr-1 inline h-3.5 w-3.5 animate-spin align-[-2px]" aria-hidden="true" />
            Confirming your payment…
          </p>
        )}
        {view && (
          <div className="mt-2 space-y-1 text-sm text-zinc-200">
            <p className="text-lg font-semibold text-zinc-100">{view.plan === "pro" ? "Pro" : "Free"} plan</p>
            {describePlan(view).map((line) => (
              <p key={line} className="text-xs text-zinc-400">
                {line}
              </p>
            ))}
          </div>
        )}
      </section>

      {view && canUpgrade && (
        <section className="panel">
          <PanelTitle title="Upgrade to Pro" subtitle="Cancel any time. You keep Pro until the period you paid for ends." />
          {yearlyOffered && (
            <div className="mb-3 flex gap-2" role="group" aria-label="Billing period">
              <Button size="sm" variant={yearly ? "outline" : "default"} onClick={() => setYearly(false)}>Monthly</Button>
              <Button size="sm" variant={yearly ? "default" : "outline"} onClick={() => setYearly(true)}>Yearly (cheaper)</Button>
            </div>
          )}
          {anyProvider ? (
            <div className="flex flex-wrap gap-3">
              {view.providers.stripe && (
                <Button onClick={() => void goTo("stripe")} disabled={busy !== null}>
                  {busy === "stripe" ? "Opening…" : yearly && view.annual?.stripe ? "Pay by card (yearly)" : "Pay by card"}
                </Button>
              )}
              {view.providers.paystack && (
                <Button variant={view.providers.stripe ? "outline" : "default"} onClick={() => void goTo("paystack")} disabled={busy !== null}>
                  {busy === "paystack" ? "Opening…" : yearly && view.annual?.paystack ? "Pay with Paystack (yearly)" : "Pay with Paystack"}
                </Button>
              )}
            </div>
          ) : (
            <p className="micro-disclaimer">Paid plans are not available yet.</p>
          )}
          <p className="micro-disclaimer">
            Pro is {formatPrice("usd", PRO_PRICE.usd.month)} a month or {formatPrice("usd", PRO_PRICE.usd.year)} a year by card (Stripe), or {formatPrice("ngn", PRO_PRICE.ngn.month)} a month or {formatPrice("ngn", PRO_PRICE.ngn.year)} a year in naira (Paystack). The final price is confirmed at checkout.
            Payments are handled by Stripe and Paystack; {BRAND_NAME} never sees your card details.
          </p>
        </section>
      )}

      {view && paying && subscription && (
        <section className="panel">
          <PanelTitle title="Manage your subscription" />
          <div className="flex flex-wrap items-center gap-3">
            {subscription.provider === "stripe" && (
              <Button variant="outline" onClick={() => void goTo("portal")} disabled={busy !== null}>
                {busy === "portal" ? "Opening…" : "Update card, invoices or cancel"}
              </Button>
            )}
            {subscription.provider === "paystack" &&
              !subscription.cancelAtPeriodEnd &&
              (confirmingCancel ? (
                <>
                  <span className="text-xs text-zinc-300">Stop renewing? You keep Pro until the paid period ends.</span>
                  <Button variant="destructive" size="sm" onClick={() => void cancel()} disabled={busy !== null}>
                    {busy === "cancel" ? "Cancelling…" : "Yes, cancel"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setConfirmingCancel(false)}>
                    Keep subscription
                  </Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => setConfirmingCancel(true)}>
                  Cancel subscription
                </Button>
              ))}
          </div>
        </section>
      )}

      {view?.payments && view.payments.length > 0 && (
        <section className="panel">
          <PanelTitle title="Payments" subtitle="Your receipts. Your payment provider also emails one for each payment." />
          <ul className="divide-y divide-zinc-800 text-[13px]">
            {view.payments.map((payment) => (
              <li key={payment.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-zinc-300">{formatDate(payment.occurredAt)} · {payment.provider === "paystack" ? "Paystack" : "Card"}</span>
                <span className={payment.status === "paid" ? "font-mono text-zinc-100" : "font-mono text-zinc-500"}>
                  {payment.status === "refunded" ? "−" : ""}{formatMoney(payment.amount, payment.currency)}{payment.status !== "paid" && ` (${payment.status})`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <PanelTitle title="What each plan includes" />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-zinc-300">
            <thead className="text-zinc-500">
              <tr>
                <th className="py-2 pr-3 font-medium" />
                <th className="py-2 pr-3 font-medium">Free</th>
                <th className="py-2 font-medium">Pro</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows(view?.plans, { cfdEnabled: features?.cfd, nlStrategyEnabled: features?.nlStrategy, telegramEnabled: features?.telegram }).map((row) => (
                <tr key={row.label} className="border-t border-zinc-800">
                  <td className="py-2 pr-3 text-zinc-100">{row.label}</td>
                  <td className="py-2 pr-3">{row.free}</td>
                  <td className="py-2">{row.pro}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="micro-disclaimer">
          {BRAND_NAME} is an educational tool. Test results describe the past and are not predictions or financial advice.
        </p>
      </section>
    </div>
  );
}
