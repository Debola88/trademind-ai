import { notFound } from "next/navigation";
import { billingEnabled } from "@trademind/api/lib/billing/config";
import TradeMindApp from "@/components/trademind-app";

// Paid plans are switched off until NEXT_PUBLIC_BILLING_ENABLED=true.
export const dynamic = "force-dynamic";

export default function BillingRoute() {
  if (!billingEnabled()) notFound();
  return <TradeMindApp defaultPage="billing" />;
}
