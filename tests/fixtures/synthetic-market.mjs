const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// 80 weeks of Sunday-to-Friday hourly candles built from layered cycles plus
// noise, so weekly and daily market structure both form. Daily candles are
// built from the same hourly candles so the two timeframes agree.
export function syntheticMarket() {
  let state = 7;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const sunday = Date.UTC(2025, 0, 5);
  const hourly = [];
  let noise = 0;
  let previousClose = 1.1;
  for (let week = 0; week < 80; week += 1) {
    for (let day = 0; day < 6; day += 1) {
      for (let hour = 0; hour < 24; hour += 1) {
        const dayFloat = week * 7 + day + hour / 24;
        const base =
          1.1 + 0.12 * Math.sin(dayFloat / 70) + 0.035 * Math.sin(dayFloat / 9) + 0.008 * Math.sin(dayFloat / 1.7);
        noise = noise * 0.92 + (random() - 0.5) * 0.0016;
        const open = previousClose;
        const close = base + noise;
        hourly.push({
          time: new Date(sunday + (week * 7 + day) * DAY + hour * HOUR).toISOString(),
          open,
          high: Math.max(open, close) + random() * 0.0004,
          low: Math.min(open, close) - random() * 0.0004,
          close,
        });
        previousClose = close;
      }
    }
  }
  const daily = [];
  for (let index = 0; index < hourly.length; index += 24) {
    const day = hourly.slice(index, index + 24);
    daily.push({
      time: day[0].time,
      open: day[0].open,
      high: Math.max(...day.map((candle) => candle.high)),
      low: Math.min(...day.map((candle) => candle.low)),
      close: day.at(-1).close,
    });
  }
  return { hourly, daily };
}
