import Link from "next/link";
import type { ReactNode } from "react";
import { Activity } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import { legalDateText } from "@trademind/shared/legal";
import { SiteFooter } from "./site-footer";

/** The date both documents were last changed, from the shared legal version. */
export const LEGAL_UPDATED = legalDateText();

/** Where people can write about their data or these documents; set NEXT_PUBLIC_CONTACT_EMAIL. */
export function contactEmail() {
  const value = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

export function ContactLine({ lead }: { lead: string }) {
  const email = contactEmail();
  if (!email) return null;
  return (
    <p>
      {lead}{" "}
      <a href={`mailto:${email}`} className="text-cyan-300 hover:underline">
        {email}
      </a>
      .
    </p>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold tracking-tight text-slate-100">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-7 text-slate-300">{children}</div>
    </section>
  );
}

export function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-svh bg-[#0b0e16] px-5 text-slate-200">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center justify-between py-6">
          <Link href="/" className="flex items-center gap-3 text-lg font-semibold tracking-tight text-slate-100">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-cyan-200/10 bg-slate-800/80 text-cyan-300">
              <Activity size={20} />
            </span>
            {BRAND_NAME}
          </Link>
          <Link href="/login" className="text-sm text-slate-300 hover:text-white">
            Sign in
          </Link>
        </header>
        <article className="pb-6 pt-6">
          <h1 className="text-3xl font-semibold tracking-[-0.03em] text-slate-100">{title}</h1>
          <p className="mt-2 text-xs text-slate-500">Last updated {LEGAL_UPDATED}</p>
          {children}
        </article>
        <SiteFooter />
      </div>
    </main>
  );
}
