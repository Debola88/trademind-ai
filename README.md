# TradeMind AI

TradeMind AI is a dark-first forex analytics and paper-trading application. The repository is an npm-workspaces monorepo:

- `apps/web` — Next.js frontend (default local port 3000).
- `apps/api` — Express API (default local port 4000).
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

The root development command starts the API and frontend together. Open <http://localhost:3000>; Next.js forwards `/api/...` requests to the Express API at `API_INTERNAL_URL` (default `http://localhost:4000`). The API loads root `.env.local` and `.env`, with existing process variables taking precedence and `.env.local` taking precedence over `.env`.

You can also run either app separately:

```bash
npm run dev:web
npm run dev:api
```

## Build, lint, and test

```bash
npm run build
npm run lint
npm test
```

## Deployment

Deploy `apps/web` as the Next.js frontend (for example, on Vercel) and deploy `apps/api` as a separate Node.js service. Configure `API_INTERNAL_URL` on the frontend to the public HTTPS base URL of the Express service, without an `/api` suffix. Keep the frontend rewrite enabled so browser requests and the session cookie remain same-origin.

For Vercel, set the project's **Root Directory** to `apps/web` and keep the **Next.js** framework preset, build command, and output directory at their detected defaults (`next build` and `.next`). Enable access to source files outside the root directory so the build can resolve the root npm workspace and `packages/shared`. Do not set the output directory to the repository-level `.next`: the Next build writes its routes manifest to `apps/web/.next/routes-manifest.json`. After changing these settings, redeploy without reusing a previous build cache.

Configure these server-side variables on the API host:

- `DATABASE_URL` — PostgreSQL connection string with the hosted database's TLS options.
- `TIINGO_API_KEY` — Tiingo token with access to the required FX endpoints and intervals.
- `MARKET_DATA_INGEST_SECRET` — long random bearer token protecting ingestion and automatic forward-test endpoints.
- `OPENAI_API_KEY` — optional server-side key for AI signal review.
- `PORT` — API listener port, normally supplied by the hosting platform.
- Optional paper risk policy: `PAPER_ACCOUNT_BALANCE_USD` and `PAPER_MAX_RISK_PERCENT`.

The frontend does not need provider/database secrets. Set `API_INTERNAL_URL` in its deployment environment. When deploying the web workspace from a monorepo, ensure the host builds from the repository root/workspace context so `@trademind/shared` is available.

## Database and login

Copy `.env.example` to `.env` for local use and configure a PostgreSQL database. The Docker Compose database listens on `localhost:56000` and applies the migrations in `packages/database/migrations/` when its volume is first initialized:

```bash
docker compose up -d postgres
```

For an existing database/volume, apply migrations explicitly. To apply the authentication migration to the local Compose database:

```bash
docker compose exec -T postgres psql -U trademind -d trademind -f /docker-entrypoint-initdb.d/003_authentication.sql
```

Login is invite-only; there is no public registration or password-reset flow. After applying migrations, create or reset an account using `npm run auth:create-user` in an interactive terminal. The script prompts for the email and accepts the password without echoing it; it reads `DATABASE_URL` from the root environment files.

## Market data

Tiingo is used only by the protected ingestion endpoint. Chart, signal, backtest, and paper-trade reads use candles already stored in PostgreSQL. Existing Twelve Data candles remain until replaced by a Tiingo candle for the same pair, timeframe, and timestamp, so historical ranges may contain data from both sources.

The backfill command refreshes historical candles sequentially:

```bash
npm run market-data:backfill
```

One full backfill makes 16 Tiingo requests (four pairs × four intervals), with an 8-second pause between requests by default. Run it once when needed; repeated backfills consume quota even when candles already exist.

GitHub Actions refreshes all four Tiingo-supported app intervals for EUR/USD, GBP/USD, USD/JPY, and AUD/USD:

| Candle interval | UTC schedule | Maximum requests/day |
| --- | --- | ---: |
| 15-minute | At minutes 02, 17, 32, and 47 | 384 |
| 1-hour | At minute 07 every hour | 96 |
| 4-hour | At minute 12 every four hours | 24 |
| Daily | At 00:27 | 4 |

That is at most 508 scheduled requests per full day and 28 in any clock hour, below the Tiingo plan limits of 1,000/day and 50/hour. The workflow caps its planned schedule at 800/day and 50/hour for additional headroom. These are schedule estimates, not a live Tiingo usage counter; any separate scripts or clients using the same Tiingo token also consume quota. Requests are not automatically retried. Manual GitHub Actions runs are maintenance-only and do not ingest candles. The hourly job also synchronizes paper forward testing from stored candles without additional Tiingo calls. The market-closed check skips unnecessary refreshes, and freshness checks fail the workflow when an expected interval remains stale.

To enable GitHub Actions refreshes, configure the repository variable `MARKET_DATA_API_URL` with the HTTPS base URL of the Express API and the repository secret `MARKET_DATA_INGEST_SECRET` with the same value used by the API. Scheduled workflows may be delayed and are not a real-time monitoring guarantee.

## Application scope and limitations

The app includes dashboard and stored-candle charts, rule-based technical signals, a strategy builder, candle-based historical backtests, PostgreSQL-backed paper trades, and an AI signal review with a local fallback. The backtest models assumed spread, slippage, and commission, but it is not a broker-grade execution model; it does not model swaps, variable spreads, partial fills, or actual intrabar ordering. The application does not execute real-money trades or guarantee accuracy or profitability. A historical holdout is not proof of a repeatable edge. Forward-paper results need months of monitoring and a substantial trade sample, followed by independent review, before any live-trading consideration.
