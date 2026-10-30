# TradeMind AI

TradeMind AI is a dark-first forex analytics and paper-trading application. The repository is an npm-workspaces monorepo:

- `apps/web` — Next.js frontend (default local port 3000).
- `apps/web/src/app/api` — Next.js API route handlers deployed with the frontend.
- `apps/api` — server-side data/auth modules and maintenance scripts used by the Next.js routes.
- `packages/shared` — strategy rules, types, and logic used by both apps.
- `packages/database` — PostgreSQL migrations.

## Run locally

Requirements: Node.js 20.9+ and npm.

```bash
npm install
Copy-Item .env.example .env
# Set DATABASE_URL, TIINGO_API_KEY, and the secret values in .env.
npm run dev
```

The root development command starts Next.js, which serves both the UI and `/api/...` endpoints. Open <http://localhost:3000>. Server routes and maintenance scripts load root `.env.local` and `.env`, with existing process variables taking precedence and `.env.local` taking precedence over `.env`.

```bash
npm run dev:web
```

## Build, lint, and test

```bash
npm run build
npm run lint
npm test
```

## Deployment

Deploy the Next.js app and its API routes together on Vercel; no separate Express/API host is required. Set the Vercel project's **Root Directory** to `apps/web`, keep the **Next.js** framework preset and detected build/output settings, and allow the build to access files outside the root directory so it can resolve the root npm workspaces and `packages/shared`.

Set the database and provider secrets below as Vercel **Environment Variables** for Production (and Preview if needed). Do not set `API_INTERNAL_URL`; browser `/api/...` requests are handled by this same Next.js deployment.

Configure these server-side variables in Vercel:

- `DATABASE_URL` — PostgreSQL connection string with the hosted database's TLS options.
- `TIINGO_API_KEY` — Tiingo token with access to the required FX endpoints and intervals.
- `MARKET_DATA_INGEST_SECRET` — long random bearer token protecting ingestion and automatic forward-test endpoints.
- `OPENAI_API_KEY` — server-side key for AI signal review. It is never exposed to the browser. OpenAI runs only when a user presses **AI Analysis** on a Technical Signals card; provider errors are shown instead of being presented as AI output.
- Optional paper risk policy: `PAPER_ACCOUNT_BALANCE_USD` and `PAPER_MAX_RISK_PERCENT`.

Vercel's function limits apply to API requests; scheduled candle refreshes use small 10-candle updates, while large historical backfills should be run cautiously because a serverless request has a maximum execution duration.

## Database and login

Copy `.env.example` to `.env` for local use and configure a PostgreSQL database. The Docker Compose database listens on `localhost:56000` and applies the migrations in `packages/database/migrations/` when its volume is first initialized:

```bash
docker compose up -d postgres
```

For an existing database/volume, apply migrations explicitly. Apply each unapplied migration in order. For example, to apply the signal outcome log to the local Compose database:

```bash
docker compose exec -T postgres psql -U trademind -d trademind -f /docker-entrypoint-initdb.d/004_signal_log.sql
docker compose exec -T postgres psql -U trademind -d trademind -f /docker-entrypoint-initdb.d/005_signal_log_expiry.sql
```

Login is invite-only; there is no public registration or password-reset flow. After applying migrations, create or reset an account using `npm run auth:create-user` in an interactive terminal. The script prompts for the email and accepts the password without echoing it; it reads `DATABASE_URL` from the root environment files.

## Market data

Tiingo is used by the protected ingestion endpoint and all chart, signal, backtest, and paper-trade reads are now restricted to Tiingo candles. Existing Twelve Data rows remain in PostgreSQL but are excluded from strategy and outcome calculations; backfill all history from Tiingo before relying on long historical tests.

Directional signals with valid stops and targets are logged with their setup, rule score/grade, and any requested AI verdict. The hourly forward-test sync resolves each signal from subsequent stored Tiingo candles as target hit, stop hit, or expired and records net R after modeled forward-test costs. The Signals page reports target-hit rates with 95% Wilson ranges and average net R. AI verdict groups are descriptive comparisons only; AI does not set directions or prices. Do not treat the strategy as validated until at least 100 forward signals resolve and average net R is positive.

Signal generation requires fresh Daily and selected H1/H4 strategy data; the 15-minute feed is only for entry-zone monitoring and cannot veto the directional setup. The manual paper-order flow additionally fetches a Tiingo top-of-book quote, rejects quotes older than 60 seconds, and recalculates reward-to-risk using the editable entry price. Verify the quote against MetaTrader; the app does not place broker orders.

The backfill command refreshes historical candles sequentially:

```bash
npm run market-data:backfill
```

One full backfill makes 16 Tiingo requests (four pairs × four intervals), with an 8-second pause between requests by default. Run it once when needed; repeated backfills consume quota even when candles already exist.

GitHub Actions refreshes all four Tiingo-supported app intervals for EUR/USD, GBP/USD, USD/JPY, and AUD/USD:

| Candle interval | UTC schedule | Maximum requests/day |
| --- | --- | ---: |
| 15-minute | Every 10 minutes, at minutes 03, 13, 23, 33, 43, and 53 | 576 |
| 1-hour | At minute 07 every hour | 96 |
| 4-hour | At minute 12 every four hours | 24 |
| Daily | At 00:27 | 4 |

That is at most 700 scheduled requests per full day and 36 in any clock hour, below the Tiingo plan limits of 1,000/day and 50/hour. The workflow caps its planned schedule at 800/day and 50/hour, leaving 100 requests/day and 14/hour of schedule headroom. These are schedule estimates, not a live Tiingo usage counter; any separate scripts, manual runs, backfills, or clients using the same Tiingo token also consume quota. Requests are not automatically retried. Manual GitHub Actions runs let you choose one candle interval to refresh (1-hour by default) for all four pairs; they do not run the paper forward-test sync. The hourly scheduled job also synchronizes paper forward testing from stored candles without additional Tiingo calls. The market-closed check skips unnecessary refreshes, and freshness checks fail the workflow when an expected interval remains stale. The schedule in this table does not prove that runs are succeeding; review the latest workflow run and job logs in GitHub Actions.

To enable GitHub Actions refreshes, configure the repository variable `MARKET_DATA_API_URL` with the HTTPS base URL of your Vercel deployment (no `/api` suffix) and the repository secret `MARKET_DATA_INGEST_SECRET` with the same value configured in Vercel. Scheduled workflows may be delayed and are not a real-time monitoring guarantee.

## Application scope and limitations

The app includes dashboard and stored-candle charts, selectable Trend Pullback and Trend Trading signals and historical backtests, automated Trend Pullback paper forward tests, PostgreSQL-backed paper trades, and manually requested OpenAI candle reviews on Technical Signals cards. Trend Pullback is the primary strategy; London Momentum remains available as a separate head-to-head backtest benchmark. The Backtesting page compares both on the same completed H1 data and selected date window, applying the same spread, slippage, and commission assumptions. It reports after-cost expectancy, maximum drawdown, and the share of active months that were profitable, and selects no winner unless both strategies have at least 30 closed trades and the positive-expectancy candidate is no worse on drawdown or consistency. This comparison is an assessment aid, not proof of a repeatable edge. AI reviews assess the recent daily, selected entry-timeframe, and monitoring candles and return an advisory verdict, reasons, entry timing, and validated entry/stop/target levels when appropriate. Automatic signal refresh does not call OpenAI, and provider failures are surfaced rather than replaced with a rule-based result. Trend Trading follows daily EMA 50/200 direction and requires H1 (or H4) EMA, RSI, and stochastic momentum alignment; its backtest exits on stops, targets, or a confirmed opposite signal. The backtest models assumed spread, slippage, and commission, but it is not a broker-grade execution model; it does not model swaps, variable spreads, partial fills, or actual intrabar ordering. The application does not execute real-money trades or guarantee accuracy or profitability. A historical holdout is not proof of a repeatable edge. Forward-paper results need months of monitoring and a substantial trade sample, followed by independent review, before any live-trading consideration.
