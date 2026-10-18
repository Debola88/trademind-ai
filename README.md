# TradeMind AI

A responsive, dark-first forex analytics and paper-trading MVP built with Next.js App Router, TypeScript, Tailwind CSS v4, Recharts, and Lucide icons.

## Run locally

Requirements: Node.js 20.9+ and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Production build

```bash
npm run build
npm start
```

## What's included

- Responsive desktop sidebar and mobile navigation drawer
- Dashboard with stored-candle charts, rule-based technical signals, paper positions, and measured backtest summaries
- Functional navigation between Dashboard, Market Analysis, AI Signals, Strategy Builder, Backtesting, Paper Trading, Trade History, and Settings
- Interactive chart timeframe and instrument selectors
- Signal filtering and details
- Strategy rule toggles persisted in browser storage
- Historical London Momentum Pullback backtests using stored Postgres candles, transaction-cost assumptions, and a final 30% out-of-sample holdout
- PostgreSQL-backed paper trades with automatic candle-based stop/target progression, manual close, and journal notes
- Clear historical-data and simulation labeling; broker execution is not implemented

## Important

This remains an MVP: there is no trained model, broker, or real-money execution, and no signal probabilities are presented. Historical candles are ingested from Twelve Data into Postgres; chart, signal, and backtest reads use stored candles. Strategy configuration and the latest backtest result remain in browser storage. Paper trades are stored in Postgres and scoped to a signed browser-session cookie; they are not user accounts or synced across browsers. Paper positions advance only when new hourly candles have been ingested. The application does not autonomously ingest market data or guarantee continuous monitoring.

Do not use this application to trade real money. A single historical holdout is not proof of an edge. Live readiness requires months of continuously refreshed forward-paper results and at least 100 recorded trades, followed by independent review; neither evidence nor a broker safety gate is supplied here.

## Postgres market data

Set these server-only environment variables:

- `DATABASE_URL`: connection string for a Postgres database. Include the provider's required TLS options for hosted databases.
- `TWELVE_DATA_API_KEY`: Twelve Data API key used only by the ingestion endpoint.
- `MARKET_DATA_INGEST_SECRET`: a long random bearer token that protects ingestion.
- Optional: `MARKET_DATA_API_URL` for the backfill script (defaults to `http://localhost:3000`).

### Local PostgreSQL with Docker

Copy `.env.example` to `.env` and replace its placeholder values with random local secrets. `.env` is ignored by Git. Then start the database and app:

```bash
docker compose up -d postgres
npm run dev
```

The local Postgres container listens on `localhost:56000`, applies both SQL files in `database/migrations/` automatically on first startup, and keeps data in a named Docker volume. For an existing database created before the paper-trade migration was added, apply `database/migrations/002_paper_trades.sql` once manually; Compose init scripts do not rerun against an existing volume. The database URL, Twelve Data key, ingestion secret, and optional `PAPER_SESSION_SECRET` are read by the server; restart the Next.js server after changing them. If `PAPER_SESSION_SECRET` is unset, the server uses `MARKET_DATA_INGEST_SECRET` to sign the browser session.

After configuration, populate 5,000 candles for each supported pair and timeframe:

```bash
npm run dev
# In another terminal; set MARKET_DATA_INGEST_SECRET in that terminal first.
npm run market-data:backfill
```

The backfill script processes EUR/USD, GBP/USD, USD/JPY, and AUD/USD at 15-minute, 1-hour, 4-hour, and daily intervals sequentially, pausing eight seconds between requests by default. Pass a different count as the script's first argument (2,000–20,000); configure `MARKET_DATA_BACKFILL_DELAY_MS` to change the pause. Re-running is safe: candles are upserted by pair, timeframe, and timestamp. Schedule the protected ingestion endpoint periodically to refresh stored data. For forward paper testing, ingest each pair's 1-hour candles at least hourly; the app itself does not schedule ingestion:

```http
POST /api/market/ingest
Authorization: Bearer <MARKET_DATA_INGEST_SECRET>
Content-Type: application/json

{"symbol":"EUR/USD","timeframe":"1h","count":5000}
```

Chart, signal, and backtest reads query Postgres only; they do not call Twelve Data. The backtest's 30- and 90-day requests query the corresponding stored candle range. The Twelve Data plan must permit the requested interval and history depth; ingestion reports provider/API-key, database, and insufficient-history errors rather than substituting demo data.

## London Momentum Pullback backtest

The backtest uses historical 1-hour candles for the selected 30- or 90-day period. It reserves the first 70% of candles for indicator warm-up and reports performance only on the final 30% out-of-sample holdout. This is a single holdout test, not rolling walk-forward validation. Its rules are explicit and configurable in Strategy Builder:

- EMA20/EMA50 trend alignment determines direction.
- Entries are limited to 07:00–11:00 Europe/London time, including daylight-saving changes.
- The signal candle must pull back to EMA20 and close back on the trend side; directional candle confirmation can be toggled.
- A five-candle liquidity sweep is an optional filter.
- Entry is at the next candle's open. The stop is beyond the signal and previous four candles' swing, with a one-pip buffer.
- The target is fixed at 2R; risk is fixed at 1% of current equity per trade.
- Spread, two-sided slippage, and two-sided per-lot commission assumptions are deducted. Positions do not overlap, and when a candle touches both stop and target, the stop is assumed to fill first. The equity curve marks open positions at each candle close and estimates liquidation costs.

Trades that have not hit their stop or target by the end of the selected history remain open. Their marked-to-market P&L contributes to ending equity and drawdown, but not realized balance, win rate, or profit factor. This is a simple candle-based simulation, not a broker-grade execution model. It does not model swaps, variable spreads, partial fills, or actual intrabar price ordering; historical results do not predict future performance.

## Paper trading and readiness

Paper trades are isolated by a signed browser-session cookie and persisted in `paper_trades`. On each paper-trade read, stored completed hourly candles are applied in timestamp order; a stop is conservatively assumed to fill before a target if both are touched in the same candle. A manually closed trade uses its most recently stored mark. Journal notes are persisted alongside the trade.

Forward testing is not automated: arrange periodic ingestion for each supported pair, monitor API/database errors, and retain the data and journal for at least several months and 100+ trades before considering any separate live-trading system. No live order endpoints or broker credentials are present in this app. If ever evaluated outside this prototype, use independent controls, a 0.5–1% maximum risk-per-trade policy, and a hard maximum-drawdown stop.

## Suggested next integrations

1. Automated, observable candle ingestion and forward-test reporting
2. Rolling walk-forward evaluation with stronger execution-cost modeling
3. Multi-user authentication and account-scoped data, if required
4. Broker sandbox integration only after independent validation
