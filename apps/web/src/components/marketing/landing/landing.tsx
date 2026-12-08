import { Instrument_Serif } from "next/font/google";
import styles from "./landing.module.css";
import { BacktestReplay } from "./backtest-replay";
import { Examples, Facts, FinalCall, LandingFooter } from "./closing";
import { Hero, Nav, ProductPreview } from "./hero";
import { Platform } from "./platform";
import { Workflow } from "./sections";
import { Ticker } from "./ticker";

// The italic accent words ("real money.", "measure") use Instrument Serif.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["italic", "normal"], variable: "--font-serif", display: "swap" });

/** The public home page, for visitors who are not signed in. */
export function Landing({ signupOpen }: { signupOpen: boolean }) {
  return (
    <div className={`${styles.page} ${serif.variable} min-h-svh font-sans antialiased`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-[var(--lime)] focus:px-3 focus:py-2 focus:text-[#0b0d07]">
        Skip to content
      </a>
      <Nav signupOpen={signupOpen} />
      <main id="main">
        <Hero signupOpen={signupOpen} />
        <ProductPreview />
        <Ticker />
        <Workflow />
        <Platform />
        <BacktestReplay />
        <Facts />
        <Examples />
        <FinalCall signupOpen={signupOpen} />
      </main>
      <LandingFooter signupOpen={signupOpen} />
    </div>
  );
}
