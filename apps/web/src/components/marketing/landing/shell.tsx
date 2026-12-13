import type { ReactNode } from "react";
import { Instrument_Serif } from "next/font/google";
import styles from "./landing.module.css";
import { LandingFooter } from "./closing";
import { Nav } from "./site-nav";

// The italic accent words ("real money.", "measure") use Instrument Serif.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["italic", "normal"], variable: "--font-serif", display: "swap" });

/** The frame shared by the public pages: top bar, footer and the page's colours and fonts. */
export function PublicShell({ signupOpen, children }: { signupOpen: boolean; children: ReactNode }) {
  return (
    <div className={`${styles.page} ${serif.variable} min-h-svh font-sans antialiased`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-[var(--lime)] focus:px-3 focus:py-2 focus:text-[#0b0d07]">
        Skip to content
      </a>
      <Nav signupOpen={signupOpen} />
      <main id="main">{children}</main>
      <LandingFooter signupOpen={signupOpen} />
    </div>
  );
}
