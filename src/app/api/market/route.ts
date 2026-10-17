
import { NextRequest, NextResponse } from "next/server";

const ALLOWED_SYMBOLS = [
  "EUR/USD",
  "GBP/USD",
  "USD/JPY",
  "AUD/USD",
] as const;

const ALLOWED_INTERVALS = ["15min", "1h", "4h", "1day"] as const;

type MarketSymbol = (typeof ALLOWED_SYMBOLS)[number];
type MarketInterval = (typeof ALLOWED_INTERVALS)[number];

interface TwelveDataCandle {
  datetime: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume?: string;
}

interface TwelveDataResponse {
  status?: string;
  message?: string;
  code?: number;
  values?: TwelveDataCandle[];
  meta?: {
    symbol?: string;
    interval?: string;
    currency_base?: string;
    currency_quote?: string;
  };
}

const timeframeMap: Record<string, MarketInterval> = {
  "15m": "15min",
  "15min": "15min",
  "1H": "1h",
  "1h": "1h",
  "4H": "4h",
  "4h": "4h",
  "1D": "1day",
  "1d": "1day",
  "1day": "1day",
};

export async function GET(request: NextRequest) {
  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "Market data API key is not configured on the server." },
      { status: 500 },
    );
  }

  const { searchParams } = request.nextUrl;
  const symbol = searchParams.get("symbol") ?? "EUR/USD";
  const timeframe = searchParams.get("timeframe") ?? "1H";
  const interval = timeframeMap[timeframe];

  if (!ALLOWED_SYMBOLS.includes(symbol as MarketSymbol)) {
    return NextResponse.json(
      { error: "Unsupported currency pair." },
      { status: 400 },
    );
  }

  if (!interval || !ALLOWED_INTERVALS.includes(interval)) {
    return NextResponse.json(
      { error: "Unsupported timeframe." },
      { status: 400 },
    );
  }

  try {
    const url = new URL("https://api.twelvedata.com/time_series");

    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval);
    url.searchParams.set("outputsize", "100");
    url.searchParams.set("apikey", apiKey);

    const response = await fetch(url.toString(), {
      next: { revalidate: 30 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "The market data provider could not fulfil the request." },
        { status: 502 },
      );
    }

    const data = (await response.json()) as TwelveDataResponse;

    if (!data.values?.length) {
      return NextResponse.json(
        {
          error:
            data.message ?? "No candle data was returned by the provider.",
        },
        { status: 502 },
      );
    }

    const candles = data.values
      .map((candle) => ({
        time: candle.datetime,
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
      }))
      .sort((a, b) => a.time.localeCompare(b.time));

    const hasInvalidCandle = candles.some((candle) => {
      const { open, high, low, close, time } = candle;

      const hasInvalidNumbers = [
        open,
        high,
        low,
        close,
      ].some((value) => !Number.isFinite(value));

      const hasInvalidRange =
        high < Math.max(open, close, low) ||
        low > Math.min(open, close, high);

      return !time || hasInvalidNumbers || hasInvalidRange;
    });

    if (hasInvalidCandle) {
      return NextResponse.json(
        {
          error:
            "The provider returned inconsistent or invalid candle data.",
        },
        { status: 502 },
      );
    }

    const latestCandle = candles[candles.length - 1];

    return NextResponse.json(
      {
        symbol,
        interval,
        source: "Twelve Data",
        updatedAt: new Date().toISOString(),
        latestCandleAt: latestCandle.time,
        current: latestCandle.close,
        candles,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=30",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to retrieve market data. Please try again." },
      { status: 502 },
    );
  }
}
