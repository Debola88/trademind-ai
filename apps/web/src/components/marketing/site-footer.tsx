import Link from "next/link";
import { BRAND_NAME } from "@trademind/shared/brand";

/** Terms and privacy links, small enough to sit under any public form. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[11px] leading-5 text-slate-500 ${className}`}>
      <Link href="/terms" className="hover:text-slate-300 hover:underline">
        Terms
      </Link>
      <span aria-hidden="true"> · </span>
      <Link href="/privacy" className="hover:text-slate-300 hover:underline">
        Privacy
      </Link>
    </p>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-white/8 py-8 text-xs leading-5 text-slate-500">
      <p>
        {BRAND_NAME} is an educational tool for testing trading ideas on historical data. It is not financial advice, it
        does not predict markets, and it does not place trades. Past results do not indicate future results, and trading
        carries a real risk of loss.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span>© {new Date().getFullYear()} {BRAND_NAME}</span>
        <LegalLinks />
      </div>
    </footer>
  );
}
