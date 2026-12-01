import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import { BillingPage } from "@/components/pages/billing-page";
import { pageTitle } from "@/components/shell/navigation";

// Paid plans are switched off until NEXT_PUBLIC_BILLING_ENABLED=true.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: pageTitle.billing };

export default function BillingRoute() {
  if (!billingEnabled()) notFound();
  return <BillingPage />;
}
