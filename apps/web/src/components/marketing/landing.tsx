import Link from "next/link";
import { Activity, FlaskConical, LineChart, ShieldCheck } from "lucide-react";
import { BRAND_NAME } from "@trademind/shared/brand";
import { EXAMPLE_RESULTS } from "@/lib/launch/example-results";
import { SiteFooter } from "./site-footer";

const formatR = (value: number) => `${value >= 0 ? "+" : "-"}${Math.abs(value).toFixed(2)}R`;

const steps = [
  {
    icon: FlaskConical,
    title: "Describe a strategy",
    body: "Start from a ready-made idea or build your own: indicators, entry rules, stop, target and filters, with no code.",
  },
  {
    icon: LineChart,
    title: "Test it on history it was not tuned on",
    body: "Rolling windows of unseen data, with spread, slippage and commission taken out of every trade.",
  },
  {
    icon: ShieldCheck,
    title: "Read an honest report",
    body: "A plain pass or fail against fixed standards, the range your results could realistically fall in, and how bad the losing streaks get.",
  },
];

export function Landing({ signupOpen }: { signupOpen: boolean }) {
  return (
    <main className="min-h-svh bg-[#0b0e16] bg-[radial-gradient(ellipse_at_18%_0%,rgba(0,219,233,0.09),transparent_34rem),radial-gradient(ellipse_at_82%_60%,rgba(0,83,219,0.08),transparent_34rem)] px-5 text-slate-200">
      <div className="mx-auto max-w-4xl">
        <header className="flex items-center justify-between py-6">
          <span className="flex items-center gap-3 text-lg font-semibold tracking-tight text-slate-100">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-cyan-200/10 bg-slate-800/80 text-cyan-300">
              <Activity size={22} />
            </span>
            {BRAND_NAME}
          </span>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/login" className="text-slate-300 hover:text-white">
              Sign in
            </Link>
            {signupOpen && (
              <Link href="/signup" className="rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 hover:brightness-105">
                Create account
              </Link>
            )}
          </nav>
        </header>

        <section className="py-14 sm:py-20" aria-labelledby="hero-title">
          <h1 id="hero-title" className="max-w-3xl text-4xl font-semibold leading-[1.1] tracking-[-0.04em] text-slate-100 sm:text-6xl">
            Find out if a trading idea works <span className="text-cyan-300">before you risk money on it.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-slate-400">
            {BRAND_NAME} tests forex strategies on real price history they were not tuned on, with the costs of trading
            included, and tells you plainly whether they held up. It does not predict the market and it does not place
            trades.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            {signupOpen ? (
              <Link href="/signup" className="rounded-lg bg-cyan-300 px-6 py-3 text-sm font-semibold text-slate-950 hover:brightness-105">
                Create a free account
              </Link>
            ) : (
              <span className="rounded-lg border border-white/10 px-5 py-3 text-sm text-slate-300">Registration opens soon</span>
            )}
            <Link href="/login" className="text-sm text-cyan-300 hover:underline">
              Already have an account? Sign in
            </Link>
          </div>
        </section>

        <section className="py-10" aria-labelledby="how-title">
          <h2 id="how-title" className="text-2xl font-semibold tracking-tight text-slate-100">
            How it works
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.title} className="rounded-xl border border-white/8 bg-slate-900/50 p-5">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-800 text-cyan-300">
                  <step.icon size={18} aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-sm font-semibold text-slate-100">
                  {index + 1}. {step.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-400">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="py-10" aria-labelledby="proof-title">
          <h2 id="proof-title" className="text-2xl font-semibold tracking-tight text-slate-100">
            Most trading strategies lose money. Here is the proof.
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
            While building {BRAND_NAME} we tested four popular kinds of strategy, each exactly once, on data they had not
            been tuned on. None of them passed. This is what an honest report looks like, and why testing before trading
            matters.
          </p>
          <div className="mt-6 overflow-x-auto rounded-xl border border-white/8">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-slate-900/70 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Strategy</th>
                  <th className="px-4 py-3 font-medium">Trades tested</th>
                  <th className="px-4 py-3 font-medium">Average per trade</th>
                  <th className="px-4 py-3 font-medium">Win rate</th>
                  <th className="px-4 py-3 font-medium">Profit factor</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {EXAMPLE_RESULTS.map((row) => (
                  <tr key={row.name} className="border-t border-white/6">
                    <td className="px-4 py-3 text-slate-100">
                      {row.name}
                      <span className="block text-xs text-slate-500">{row.scope}</span>
                    </td>
                    <td className="px-4 py-3">{row.trades}</td>
                    <td className="px-4 py-3 text-rose-300">{formatR(row.avgR)}</td>
                    <td className="px-4 py-3">{row.winRatePct}%</td>
                    <td className="px-4 py-3">{row.profitFactor.toFixed(2)}</td>
                    <td className="px-4 py-3 text-rose-300">
                      Did not pass
                      {row.note && <span className="block text-xs text-slate-500">{row.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            &quot;R&quot; is the amount risked on a trade, so -0.24R means the average trade lost about a quarter of what was
            risked, after costs. To pass, a strategy needs at least 100 trades, a positive average whose 95% range stays
            above zero, and a profit factor of at least 1.2. Passing is evidence about the past, not a promise about the
            future.
          </p>
        </section>

        <section className="py-10" aria-labelledby="inside-title">
          <h2 id="inside-title" className="text-2xl font-semibold tracking-tight text-slate-100">
            What you get
          </h2>
          <ul className="mt-5 grid gap-x-8 gap-y-3 text-sm leading-6 text-slate-300 sm:grid-cols-2">
            <li>A strategy builder with indicators, rules, stops, targets and filters</li>
            <li>Real market history for EUR/USD, GBP/USD, USD/JPY and AUD/USD</li>
            <li>Costs included: spread, slippage and commission on every trade</li>
            <li>Tests on unseen windows, so a lucky fit cannot pass for an edge</li>
            <li>Drawdown and outcome ranges, not just one flattering number</li>
            <li>Saved strategies and a history of every test you have run</li>
          </ul>
        </section>

        <SiteFooter />
      </div>
    </main>
  );
}
