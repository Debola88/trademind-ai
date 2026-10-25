TradeMind AI
A responsive, dark-first forex analytics and paper-trading MVP built with Next.js App Router, TypeScript, Tailwind CSS v4, Recharts, and Lucide icons.
Run locally
Requirements: Node.js 20.9+ and npm.
```bash
npm install
npm run dev
```
Open http://localhost:3000.
Production build
```bash
npm run build
npm start
```
What's included
Responsive desktop sidebar and mobile navigation drawer
Dashboard with stored-candle charts, rule-based technical signals, paper positions, and measured backtest summaries
Functional navigation between Dashboard, Market Analysis, AI Signals, Strategy Builder, Backtesting, Paper Trading, Trade History, and Settings
Interactive chart timeframe and instrument selectors
Signal filtering and details
Strategy rule toggles persisted in browser storage
Historical London Momentum Pullback backtests using stored Postgres candles, transaction-cost assumptions, and a selected 7-, 30-, or 90-day out-of-sample window
PostgreSQL-backed paper trades with automatic candle-based stop/target progression, manual close, and journal notes
Clear historical-data and simulation labeling; broker execution is not implemented
Important
This remains an MVP: there is no trained model, broker, or real-money execution, and no signal probabilities are presented. Historical candles are ingested from Tiingo into Postgres; chart, signal, and backtest reads use stored candles. Strategy configuration and the latest backtest result remain in browser storage. Paper trades are stored in Postgres and scoped to a signed browser-session cookie; they are not user accounts or synced across browsers. Paper positions advance only when new hourly candles have been ingested. When the GitHub Actions refresh workflow is configured, it automatically refreshes recent candles and prunes old rows to bounded per-timeframe retention limits; the app still does not guarantee real-time monitoring.
Do not use this application to trade real money. A single historical holdout is not proof of an edge. Live readiness requires months of continuously refreshed forward-paper results and at least 100 recorded trades, followed by independent review; neither evidence nor a broker safety gate is supplied here.
Postgres market data
Set these server-only environment variables:
`DATABASE_URL`: connection string for a Postgres database. Include the provider's required TLS options for hosted databases.
`TIINGO_API_KEY`: Tiingo API token used only by the ingestion endpoint. The Tiingo account must include access to the FX prices endpoint and requested resampling intervals.
`MARKET_DATA_INGEST_SECRET`: a long random bearer token that protects ingestion.
Optional: `MARKET_DATA_API_URL` for the backfill script (defaults to `http://localhost:3000`).
Local PostgreSQL with Docker
Copy `.env.example` to `.env`, provide a rotated Tiingo API token, and replace the secret placeholders with independently generated random values. `.env` is ignored by Git. Never paste provider tokens into chat or commit them. Then start the database and app:
```bash
docker compose up -d postgres
npm run dev
```
The local Postgres container listens on `localhost:56000`, applies migration files in `database/migrations/` automatically on first startup, and keeps data in a named Docker volume. Init scripts do not rerun against an existing volume; apply the authentication migration once before using login:
```bash
docker compose up -d postgres
docker compose exec -T postgres psql -U trademind -d trademind -f /docker-entrypoint-initdb.d/003_authentication.sql
```
The database URL and Tiingo API token are read by the server; restart the Next.js server after changing them.
Invite-only login uses the same PostgreSQL database. Dashboard pages and user-facing APIs require a valid sign-in session; the scheduled ingestion and forward-test endpoints remain protected by their existing bearer secret. After applying the authentication migration, run `npm run auth:create-user` in an interactive terminal to create an account or reset its password. The email is prompted normally and the password is entered without being echoed. The script reads `DATABASE_URL` from `.env`; for a hosted database, set `DATABASE_URL` to that database's private connection string before running it. There is no public registration or email-based password reset; users must contact the workspace administrator. For Vercel, set `DATABASE_URL` for the app, apply the migration to that database, and provision the account against that same database before signing in. Existing paper trades in the current browser session are attached to the first account that signs in from that browser when the old signed session cookie is still valid.
After configuration, populate 5,000 candles for each supported pair and timeframe:
```bash
npm run dev
# In another terminal; set MARKET_DATA_INGEST_SECRET in that terminal first.
npm run market-data:backfill
```
The backfill script processes EUR/USD, GBP/USD, USD/JPY, and AUD/USD at 15-minute, 1-hour, 4-hour, and daily intervals sequentially, pausing eight seconds between requests by default. Pass a different count as the script's first argument (2,000–20,000); configure `MARKET_DATA_BACKFILL_DELAY_MS` to change the pause. The script explicitly uses `backfill` mode and does not automatically retry failed requests. Re-running is safe: overlapping candles are upserted by pair, timeframe, and timestamp.
```http
POST /api/market/ingest
Authorization: Bearer <MARKET_DATA_INGEST_SECRET>
Content-Type: application/json

{"symbol":"EUR/USD","timeframe":"1h","mode":"refresh","count":10}
```
For regular refreshes, `mode` defaults to `refresh`, `count` defaults to 10, and requests are bounded to 1–500 latest candles. This re-fetches a small recent window so delayed or revised provider candles can be upserted. Use `mode: "backfill"` for historical imports; it defaults to 5,000 candles and allows 2,000–20,000, and the backfill script selects this mode automatically.
Every successful upsert also enforces a per-pair retention limit inside the same database transaction: 3,000 15-minute candles, 10,000 hourly candles, 1,500 four-hour candles, and 1,000 daily candles. This keeps the table from growing indefinitely while preserving the hourly history needed by the 90-day backtest. The scheduled refresh gradually prunes existing oversized sets; the next refresh of each pair/timeframe applies that limit. `market_candle_syncs.candles_stored` reflects the post-cleanup row count.
The cloud workflow refreshes only `1h` candles at minute 7 of each hour and `1day` candles at 00:27 UTC, for all four currency pairs. `15min` and `4h` candles are unscheduled. The maximum scheduled usage is 96 hourly calls plus 4 daily calls, or 100 provider calls per day; this is a ceiling, not a target. `MARKET_DATA_DAILY_API_CALL_BUDGET` defaults to 100 and the script refuses a schedule whose calculated daily call upper bound exceeds it. Manual Run workflow dispatches are maintenance-only and do not ingest candles or force refreshes until a safe budgeted manual refresh is implemented. Refresh requests are not automatically retried. Forex-closed periods are skipped for scheduled runs. The script waits eight seconds between provider requests by default, checks freshness for refreshed candles, logs upserted/deleted rows and reports failures. The hourly run then synchronizes the forward paper test from completed 1-hour candles.
Cloud schedule (works while your PC is off)
The repository includes a GitHub Actions workflow with the 1-hour and daily refresh schedules; it can also be started manually for maintenance checks.
Before enabling it, deploy TradeMind AI to a host with a publicly reachable HTTPS API and configure that host with `DATABASE_URL`, `TIINGO_API_KEY`, and `MARKET_DATA_INGEST_SECRET`. Add the same rotated Tiingo token to the host's secret environment. The database must also be remotely hosted/reachable by the app; the local Docker Postgres container is not available when your PC is off. In GitHub repository Settings → Secrets and variables → Actions, add:
Repository variable `MARKET_DATA_API_URL`: the deployed app's base URL (HTTPS, no `/api` suffix).
Repository secret `MARKET_DATA_INGEST_SECRET`: the same ingestion secret configured on the deployed app.
Then use Actions → Refresh market data → Run workflow to perform a maintenance check; it does not ingest candles. Scheduled runs do not install npm dependencies because the refresh script uses Node.js built-ins and `fetch` only. Scheduled workflows run from the default branch; GitHub can delay scheduled starts during busy periods, so this is not a real-time guarantee. The hosted API/database must remain available. Forex closure periods (including the first hour after Sunday reopening) are excluded from the age check; market holidays may still produce stale-data alerts. For a local-only setup, run `npm run market-data:refresh` hourly from Windows Task Scheduler instead, with the Next.js server running; that local task will not execute while the PC is off.
The candlestick chart re-reads the market API every 60 seconds while visible; this only reads the database and does not call Tiingo. GitHub Actions ingests the assigned candle interval and applies retention cleanup even while your PC is off. Confirm the cloud workflow is succeeding and candle timestamps are fresh before treating paper-trading records as forward-test evidence.
Chart, signal, and backtest reads query Postgres only; they do not call Tiingo. The backtest's 7-, 30-, and 90-day windows read stored candles. Tiingo plan entitlements and historical depth must be verified for each requested FX interval; ingestion reports provider/API-key, database, and insufficient-history errors rather than substituting demo data. Existing Twelve Data rows are retained unless a Tiingo candle with the same pair, timeframe, and timestamp overwrites them. Until each relevant historical range is backfilled, older history may remain from Twelve Data, so tests can span mixed provider sources.
Live signal cards distinguish the daily directional bias, measured hourly pullback checks, risk validation, and entry confirmation. The strategy reads stored 1-hour and 4-hour candles separately, prefers H1 when at least 20 completed candles are available, and falls back to H4 only when H1 history is insufficient; 4-hour ingestion remains unscheduled. The displayed rule score is a weighted checklist total, not a win probability. BUY/SELL describes a directional setup only; entry is confirmed only by fresh 15-minute monitoring candles inside its planned zone. Missing or over-20-minute-old monitoring data is marked stale and cannot confirm an entry.
London Momentum Pullback backtest
The selected 7-, 30-, or 90-day period defines the out-of-sample test window. Earlier stored 1-hour candles provide the strategy's historical context and indicator warm-up; the app requests approximately 3.33 times the selected window to leave sufficient pre-test data. The engine requires at least 200 total candles, including 50 prior candles and 60 completed candles in the holdout, and reports performance only within the selected window. This is a single holdout test, not rolling walk-forward validation. Ensure the database has enough backfilled hourly history (approximately 24, 100, or 300 days for the respective windows); for the 90-day window, backfill at least 10,000 1-hour candles. Its rules are explicit and configurable in Strategy Builder:
EMA20/EMA50 trend alignment determines direction.
Entries are limited to 07:00–11:00 Europe/London time, including daylight-saving changes.
The signal candle must pull back to EMA20 and close back on the trend side; directional candle confirmation can be toggled.
A five-candle liquidity sweep is an optional filter.
Entry is at the next candle's open. The stop is beyond the signal and previous four candles' swing, with a one-pip buffer.
The target is fixed at 2R; risk is fixed at 1% of current equity per trade.
Spread, two-sided slippage, and two-sided per-lot commission assumptions are deducted. Positions do not overlap, and when a candle touches both stop and target, the stop is assumed to fill first. The equity curve marks open positions at each candle close and estimates liquidation costs.
Trades that have not hit their stop or target by the end of the selected history remain open. Their marked-to-market P&L contributes to ending equity and drawdown, but not realized balance, win rate, or profit factor. This is a simple candle-based simulation, not a broker-grade execution model. It does not model swaps, variable spreads, partial fills, or actual intrabar price ordering; historical results do not predict future performance.
Paper trading and readiness
Paper trades are isolated by a signed browser-session cookie and persisted in `paper_trades`. The API enforces a per-trade maximum loss at the configured stop: `PAPER_MAX_RISK_PERCENT` (default `1`) of `PAPER_ACCOUNT_BALANCE_USD` (default `$10,000`). The Strategy Builder displays this server-provided policy, and the order ticket estimates the stop risk; the API independently rejects an order over the limit. Configure these values on the server and restart the app after changes. The check estimates loss from entry-to-stop distance using standard FX lot/pip values; it does not include gaps, spreads, commissions, swaps, slippage, or aggregate exposure across open trades, so realized losses can exceed the configured cap. This is a paper-order guard, not a real-broker control.
On each paper-trade read, stored completed hourly candles are applied in timestamp order; a stop is conservatively assumed to fill before a target if both are touched in the same candle. A manually closed trade uses its most recently stored mark. Journal notes are persisted alongside the trade.
`npm test` runs strategy/math checks plus request-to-handler API lifecycle tests for ingestion limits, paper-order validation, API serialization, persistence calls, journal/manual close, and candle-based stop/target settlement. The integration harness uses controlled in-memory persistence and a fake PostgreSQL client; it does not contact Tiingo or validate against a live PostgreSQL instance.
The cloud refresh workflow is prepared but is not active until you deploy the API/database and configure its GitHub Actions variable and secret as described above. After enabling it, monitor failed workflow runs and retain forward-paper data and journals for several months and 100+ trades before considering any separate live-trading system. No live order endpoints or broker credentials are present in this app. If ever evaluated outside this prototype, use independent controls, a 0.5–1% maximum risk-per-trade policy, and a hard maximum-drawdown stop.
Suggested next integrations
Deploy the app with managed Postgres, then configure and monitor the cloud ingestion workflow
Rolling walk-forward evaluation with stronger execution-cost modeling
Multi-user authentication and account-scoped data, if required
Broker sandbox integration only after independent validation