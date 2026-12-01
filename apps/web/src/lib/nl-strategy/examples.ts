// Plain-English strategies used as starting points in the app and shown on the home page.

/** Plain-English examples traders can start from and edit. */
export const EXAMPLE_DESCRIPTIONS = [
  "Buy EUR/USD on the 1-hour chart when price pulls back to the 20 EMA in a daily uptrend (price above the 200 EMA) and the candle closes back above it. Stop below the last 5 candles' low, target 2R.",
  "Trade breakouts of the previous 20 candles' high or low on the 4-hour chart, only in the direction of the daily trend. Stop 1.5 ATR, target 3 ATR, only during London and New York.",
  "When RSI(14) on the hourly chart crosses back above 30 and the daily trend is up, buy. Sell when it crosses back below 70 in a downtrend. Stop just beyond the signal candle, take profit at 2 times risk.",
  "Gold on the 15-minute chart: buy a bullish engulfing candle above the 50 EMA during the New York session, sell a bearish engulfing below it. 1R stop using ATR, 1.5R target, at most 2 losing trades a day.",
  "Go with MACD crossing its signal line on the 1-hour chart when the 50 EMA is above the 200 EMA on the daily. Exit when price closes back below the 20 EMA instead of a fixed target. Stop 2 ATR.",
  "Swing trade the S&P 500 on 4-hour candles: buy when price crosses above the 50 EMA while the daily structure makes higher highs and higher lows. Stop beyond the last 10 candles' low, target 2.5R, flat for the weekend.",
  "Buy when the stochastic %K crosses above %D below 20 in an uptrend on the 1-hour chart; mirror for sells above 80. Risk 0.5% per trade, stop 1.5 ATR, target 2R.",
  "Trade the London open only: between 07:00 and 10:00 UTC, buy a break above the Asian session high on the 15-minute chart if the 4-hour trend is up. Stop at the middle of the range, target 2R.",
];
