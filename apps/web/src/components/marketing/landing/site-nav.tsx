"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { CorraMark } from "./brand";

const LINKS = [
  ["How it works", "/#how-it-works"],
  ["Platform", "/#platform"],
  ["Example", "/#example"],
  ["Pricing", "/pricing"],
] as const;

/**
 * The top bar of the public pages: the mark, a few plain links and the sign-in
 * buttons. It sits flat on the page and gets a solid background once the page
 * scrolls under it. On phones the links open in a panel below the bar.
 */
export function Nav({ signupOpen }: { signupOpen: boolean }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // The phone menu closes on Escape and when the window grows past phone width.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => wide.matches && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [menuOpen]);

  const primary = signupOpen ? { href: "/signup", label: "Start free" } : { href: "/login", label: "Sign in" };
  const solid = scrolled || menuOpen;

  return (
    <header className={`fixed inset-x-0 top-0 z-50 border-b transition-colors duration-200 ${solid ? "border-white/[0.08] bg-[#07080b]/95 backdrop-blur" : "border-transparent bg-transparent"}`}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-8 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5" aria-label="CorraTrade home" onClick={() => setMenuOpen(false)}>
          <CorraMark />
          <span className="text-[15px] font-semibold tracking-tight">corra<span className="font-normal text-[var(--muted)]">trade</span></span>
        </Link>

        <nav className="hidden items-center gap-7 md:flex" aria-label="Main">
          {LINKS.map(([label, href]) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className={`text-[14px] transition-colors hover:text-[var(--text)] ${pathname === href ? "text-[var(--text)]" : "text-[var(--muted)]"}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {signupOpen && (
            <Link href="/login" className="hidden px-3 py-2 text-[14px] text-[var(--muted)] transition-colors hover:text-[var(--text)] sm:inline-flex">
              Sign in
            </Link>
          )}
          <Link href={primary.href} className="hidden h-9 items-center rounded-lg bg-[var(--lime)] px-4 text-[13px] font-semibold text-[#0b0d07] transition-opacity hover:opacity-90 sm:inline-flex">
            {primary.label}
          </Link>
          <button
            type="button"
            className="grid h-10 w-10 place-items-center rounded-lg text-[var(--text)] hover:bg-white/[0.06] md:hidden"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      <div id="site-menu" hidden={!menuOpen} className="border-t border-white/[0.08] bg-[#07080b] px-5 pb-5 pt-2 md:hidden">
        <nav aria-label="Main" className="divide-y divide-white/[0.06]">
          {LINKS.map(([label, href]) => (
            <Link key={href} href={href} onClick={() => setMenuOpen(false)} className="block py-3.5 text-[16px] text-[var(--text)]">
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-3 grid gap-2">
          <Link href={primary.href} onClick={() => setMenuOpen(false)} className="flex h-11 items-center justify-center rounded-lg bg-[var(--lime)] text-[14px] font-semibold text-[#0b0d07]">
            {primary.label}
          </Link>
          {signupOpen && (
            <Link href="/login" onClick={() => setMenuOpen(false)} className="flex h-11 items-center justify-center rounded-lg border border-white/10 text-[14px] text-[var(--text)]">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
