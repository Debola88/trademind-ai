import type { Metadata } from "next";
import Link from "next/link";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import { BillingPage } from "@/components/pages/billing-page";
import { pageTitle } from "@/components/shell/navigation";

// Paid plans are switched off until NEXT_PUBLIC_BILLING_ENABLED=true.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: pageTitle.billing };

export default function BillingRoute() {
  // Many "Upgrade to Pro" buttons point here, so while paid plans are off say so instead of showing a 404.
  if (!billingEnabled()) {
    return (
      <div className="dashboard-stack">
        <section className="panel">
          <h2 className="text-[15px] font-semibold text-zinc-100">Pro subscriptions open soon</h2>
          <p className="mt-2 max-w-xl text-[13px] leading-6 text-zinc-400">
            Paid plans are not open yet, so there is nothing to buy today. Every new account starts with a Pro trial, and the Free plan keeps working after it. You will be told here and by notification when Pro is available.
          </p>
          <Link href="/pricing" className="primary-button mt-4 inline-flex">See what Pro includes</Link>
        </section>
      </div>
    );
  }
  return <BillingPage />;
}
