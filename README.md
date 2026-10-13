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
- Strategy rule toggles and simulated backtest action
- Paper trade ticket with basic validation and local in-memory simulated positions
- Clear demo-data labeling

## Important

This is a frontend MVP with illustrative data. It does not connect to a live market feed, trained model, broker, or real-money account. Model probabilities are not verified win probabilities and must not be treated as trading advice. Data resets on page refresh; persistence and backend integration are future work.

## Suggested next integrations

1. Market data provider adapter
2. Python model inference API
3. Strategy evaluation and walk-forward backtesting service
4. Database persistence for strategies and paper trades
5. Broker sandbox integration only after validation
