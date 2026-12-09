// Trading hours, weekend closes and overnight rollovers for registry
// instruments. Sessions are written in the market's own time zone, so
// daylight-saving changes are handled by Intl rather than hard-coded offsets.
// Exchange holidays are not modelled.

import { ROLLOVER } from "./registry.mjs";

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const formatters = new Map();
function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(
      tz,
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        weekday: "short",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
  }
  return formatters.get(tz);
}

/** Local calendar parts of a moment in a time zone. */
export function zonedParts(date, tz) {
  const parts = Object.fromEntries(formatter(tz).formatToParts(date).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    isoDay: WEEKDAY[parts.weekday],
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** The instant a wall-clock time occurs in a time zone. */
export function zonedTimeToUtc({ year, month, day, minutes }, tz) {
  const target = Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
  let guess = target;
  // Two passes settle the offset, including on daylight-saving change days.
  for (let pass = 0; pass < 2; pass += 1) {
    const local = zonedParts(new Date(guess), tz);
    const seen = Date.UTC(local.year, local.month - 1, local.day, Math.floor(local.minutes / 60), local.minutes % 60);
    guess += target - seen;
  }
  return new Date(guess);
}

const toMinutes = (clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

const weekMinute = ({ isoDay, minutes }) => (isoDay - 1) * MINUTES_PER_DAY + minutes;

/** Open intervals as [start, end) minutes of the local week, merged and sorted. */
function weeklyIntervals(tradingHours) {
  const intervals = [];
  for (const session of tradingHours.sessions) {
    for (const day of session.days) {
      const start = (day - 1) * MINUTES_PER_DAY + toMinutes(session.open);
      const end = (day - 1) * MINUTES_PER_DAY + toMinutes(session.close);
      intervals.push([start, end]);
    }
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const interval of intervals) {
    const last = merged.at(-1);
    if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
    else merged.push([...interval]);
  }
  return merged;
}

const intervalCache = new WeakMap();
function cachedIntervals(tradingHours) {
  if (!intervalCache.has(tradingHours)) intervalCache.set(tradingHours, weeklyIntervals(tradingHours));
  return intervalCache.get(tradingHours);
}

export function isMarketOpen(instrument, date) {
  const minute = weekMinute(zonedParts(date, instrument.tradingHours.tz));
  return cachedIntervals(instrument.tradingHours).some(([start, end]) => minute >= start && minute < end);
}

const STEP_MS = 5 * 60_000;

/**
 * Minutes the market was open between two moments, in 5-minute steps (close
 * enough for data-freshness checks). Looks back at most `maxDays`.
 */
export function openMinutesBetween(instrument, from, to, maxDays = 4) {
  const end = to.getTime();
  const start = Math.max(from.getTime(), end - maxDays * 86_400_000);
  let minutes = 0;
  for (let time = start; time < end; time += STEP_MS) {
    const slice = Math.min(STEP_MS, end - time);
    if (isMarketOpen(instrument, new Date(time + slice / 2))) minutes += slice / 60_000;
  }
  return minutes;
}

/**
 * How long the market has been open without a break, and how long it was
 * closed just before that (both in minutes, in 5-minute steps, looking back
 * at most `maxHours`). Zeros when it is closed now.
 */
export function currentSession(instrument, date, maxHours = 72) {
  const limit = date.getTime() - maxHours * 3_600_000;
  let time = date.getTime() - STEP_MS / 2;
  let openFor = 0;
  while (time > limit && isMarketOpen(instrument, new Date(time))) {
    openFor += 5;
    time -= STEP_MS;
  }
  if (openFor === 0) return { openFor: 0, closedBefore: 0 };
  let closedBefore = 0;
  while (time > limit && !isMarketOpen(instrument, new Date(time))) {
    closedBefore += 5;
    time -= STEP_MS;
  }
  return { openFor, closedBefore };
}

/** Open hours in a normal week; used to estimate how many candles a date range holds. */
export function openHoursPerWeek(instrument) {
  return cachedIntervals(instrument.tradingHours).reduce((sum, [start, end]) => sum + (end - start), 0) / 60;
}

/**
 * The minute of the local week the market shuts for the weekend: the start of
 * its longest closed gap. Null for markets that never close (crypto).
 */
export function weeklyCloseMinute(instrument) {
  const intervals = cachedIntervals(instrument.tradingHours);
  const open = intervals.reduce((sum, [start, end]) => sum + (end - start), 0);
  if (open >= MINUTES_PER_WEEK) return null;
  let best = { length: -1, start: 0 };
  intervals.forEach(([, end], index) => {
    const nextStart = index + 1 < intervals.length ? intervals[index + 1][0] : intervals[0][0] + MINUTES_PER_WEEK;
    const length = nextStart - end;
    if (length > best.length) best = { length, start: end % MINUTES_PER_WEEK };
  });
  return best.start;
}

/** Minutes from `date` until the weekend close, or null for 24/7 markets. */
export function minutesUntilWeeklyClose(instrument, date) {
  const close = weeklyCloseMinute(instrument);
  if (close === null) return null;
  const now = weekMinute(zonedParts(date, instrument.tradingHours.tz));
  return (close - now + MINUTES_PER_WEEK) % MINUTES_PER_WEEK;
}

/**
 * For the "Open · closes in 3h 12m" label: whether the market is open now and
 * when that next changes (to the minute, searching up to 8 days ahead).
 */
export function marketStatus(instrument, now = new Date()) {
  const open = isMarketOpen(instrument, now);
  const step = 15 * 60 * 1000;
  let probe = now.getTime();
  const limit = probe + 8 * DAY_MS;
  while (probe < limit) {
    const next = probe + step;
    if (isMarketOpen(instrument, new Date(next)) !== open) {
      // Narrow the 15-minute window down to the minute.
      let low = probe;
      let high = next;
      while (high - low > 60_000) {
        const mid = Math.floor((low + high) / 2 / 60_000) * 60_000;
        if (mid <= low) break;
        if (isMarketOpen(instrument, new Date(mid)) === open) low = mid;
        else high = mid;
      }
      return { open, changesAt: new Date(high) };
    }
    probe = next;
  }
  return { open, changesAt: null };
}

/**
 * Days of financing charged for holding a position from `fromMs` to `toMs`:
 * one per rollover (17:00 New York) crossed. With a triple day (Wednesday for
 * FX and metals, Friday for indices), that rollover counts three and no
 * weekend rollovers occur; without one (crypto), every night counts once.
 */
export function rolloverDays(fromMs, toMs, tripleDay) {
  if (!(toMs > fromMs)) return 0;
  const rolloverMinutes = toMinutes(ROLLOVER.time);
  let days = 0;
  const start = zonedParts(new Date(fromMs), ROLLOVER.tz);
  // Walk local calendar days from the opening day; cheap for realistic holds.
  for (let offset = 0; offset < 400; offset += 1) {
    const calendar = new Date(Date.UTC(start.year, start.month - 1, start.day + offset));
    const instant = zonedTimeToUtc(
      { year: calendar.getUTCFullYear(), month: calendar.getUTCMonth() + 1, day: calendar.getUTCDate(), minutes: rolloverMinutes },
      ROLLOVER.tz,
    ).getTime();
    if (instant > toMs) break;
    if (instant <= fromMs) continue;
    const isoDay = calendar.getUTCDay() === 0 ? 7 : calendar.getUTCDay();
    if (tripleDay === null || tripleDay === undefined) days += 1;
    else if (isoDay <= 5) days += isoDay === tripleDay ? 3 : 1;
  }
  return days;
}
