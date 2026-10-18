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
- Dashboard with illustrative market chart, AI analysis, signals, metrics, and positions
- Functional navigation between Dashboard, Market Analysis, AI Signals, Strategy Builder, Backtesting, Paper Trading, Trade History, and Settings
- Interactive chart timeframe and instrument selectors
- Signal filtering and details
- Strategy rule toggles persisted in browser storage
- Historical London Momentum Pullback backtests using the configured Twelve Data feed
- Paper trade ticket with basic validation and browser-persisted simulated positions
- Clear demo-data labeling

## Important

This remains an MVP: dashboard summaries and model probabilities are illustrative, and there is no trained model, broker, or real-money execution. Historical candles are ingested from Twelve Data into Postgres; chart and backtest reads are served from Postgres. Strategies, paper positions, and the latest backtest result are stored in this browser's local storage; they are not synced across devices or users.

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

The local Postgres container listens on `localhost:56000`, applies `database/migrations/001_market_candles.sql` automatically on first startup, and keeps data in a named Docker volume. For an existing database, apply the migration once manually. The database URL, Twelve Data key, and ingestion secret are read by the server; restart the Next.js server after changing them.

After configuration, populate 5,000 candles for each supported pair and timeframe:

```bash
npm run dev
# In another terminal; set MARKET_DATA_INGEST_SECRET in that terminal first.
npm run market-data:backfill
```

The backfill script processes EUR/USD, GBP/USD, USD/JPY, and AUD/USD at 15-minute, 1-hour, 4-hour, and daily intervals sequentially, pausing eight seconds between requests by default. Pass a different count as the script's first argument (2,000–20,000); configure `MARKET_DATA_BACKFILL_DELAY_MS` to change the pause. Re-running is safe: candles are upserted by pair, timeframe, and timestamp. Schedule the same protected ingestion endpoint periodically to refresh stored data:

```http
POST /api/market/ingest
Authorization: Bearer <MARKET_DATA_INGEST_SECRET>
Content-Type: application/json

{"symbol":"EUR/USD","timeframe":"1h","count":5000}
```

Chart and backtest reads now query Postgres only; they do not call Twelve Data. The backtest's 7-, 30-, and 90-day requests query the corresponding stored candle range. The Twelve Data plan must permit the requested interval and history depth; ingestion reports provider/API-key, database, and insufficient-history errors rather than substituting demo data.

## London Momentum Pullback backtest

The backtest uses historical 1-hour candles for the selected 7-, 30-, or 90-day period. Its rules are explicit and configurable in Strategy Builder:

- EMA20/EMA50 trend alignment determines direction.
- Entries are limited to 07:00–11:00 Europe/London time, including daylight-saving changes.
- The signal candle must pull back to EMA20 and close back on the trend side; directional candle confirmation can be toggled.
- A five-candle liquidity sweep is an optional filter.
- Entry is at the next candle's open. The stop is beyond the signal and previous four candles' swing, with a one-pip buffer.
- The default target is 2R (1.5R when that rule is disabled); risk is fixed at 1% of current equity per trade.
- Spread and round-trip slippage assumptions are deducted. Positions do not overlap, and when a candle touches both stop and target, the stop is assumed to fill first.

This is a simple candle-based simulation, not a broker-grade execution model. It excludes commissions, swaps, and intrabar price ordering, and historical results do not predict future performance.

## Suggested next integrations

1. Python model inference API
2. Strategy evaluation and walk-forward backtesting service
3. Database persistence for multi-user strategies and paper trades
4. Broker sandbox integration only after validation
