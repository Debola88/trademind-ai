import Link from "next/link";
import { BRAND_NAME } from "@trademind/shared/brand";

/** Terms and privacy links, small enough to sit under any public form. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`text-[11px] leading-5 text-zinc-500 ${className}`}>
      <Link href="/terms" className="hover:text-zinc-300 hover:underline">
        Terms
      </Link>
      <span aria-hidden="true"> · </span>
      <Link href="/privacy" className="hover:text-zinc-300 hover:underline">
        Privacy
      </Link>
      <span aria-hidden="true"> · </span>
      <Link href="/status" className="hover:text-zinc-300 hover:underline">
        Status
      </Link>
    </p>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-white/8 py-8 text-xs leading-5 text-zinc-500">
      <p>
        {BRAND_NAME} helps you write, test and run your own trading rules. It is not financial advice and it does not
        predict markets. It places trades only through a broker account you connect, under the permissions you set. Past
        results do not indicate future results, and trading carries a real risk of loss.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span>© {new Date().getFullYear()} {BRAND_NAME}</span>
        <LegalLinks />
      </div>
    </footer>
  );
}
