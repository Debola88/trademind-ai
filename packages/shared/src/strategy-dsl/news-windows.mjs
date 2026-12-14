// "Stay out around data releases".
//
// There is no economic-calendar feed connected, so this does not know which
// releases actually happen on a given day or how important they are. It uses
// the times major releases are usually published at, in the local time of the
// place that publishes them (daylight saving included), on every weekday:
//   us_morning     08:30 New York    jobs, inflation, retail sales, jobless claims
//   us_afternoon   14:00 New York    interest-rate decisions (FOMC) and minutes
//   uk_morning     07:00 London      UK jobs, inflation and growth figures
//   euro_morning   10:00 Berlin      euro-area inflation, PMIs and sentiment
// It is stricter than a real calendar (it also skips days with no release)
// and it misses unscheduled news, so say so wherever it is shown.

export const NEWS_EVENTS = Object.freeze({
  us_morning: { label: "US morning releases (08:30 New York)", zone: "America/New_York", hour: 8, minute: 30 },
  us_afternoon: { label: "US afternoon releases and rate decisions (14:00 New York)", zone: "America/New_York", hour: 14, minute: 0 },
  uk_morning: { label: "UK releases (07:00 London)", zone: "Europe/London", hour: 7, minute: 0 },
  euro_morning: { label: "Euro-area releases (10:00 Berlin)", zone: "Europe/Berlin", hour: 10, minute: 0 },
});

export const NEWS_MAX_MINUTES = 120;
const DAY = 86_400_000;
const MINUTE = 60_000;

const formatters = new Map();
function formatterFor(zone) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** How far a zone's clock is ahead of UTC at an instant, in ms. */
function offsetMs(zone, instant) {
  const parts = Object.fromEntries(formatterFor(zone).formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(instant / 1000) * 1000;
}

/**
 * The instants (UTC ms) the chosen releases are published on the UTC day that
 * starts at `dayStart`, or none on a weekend. Every release time above falls
 * on the same UTC date as its local date, so a UTC day is enough.
 */
export function releaseInstants(events, dayStart) {
  const weekday = new Date(dayStart).getUTCDay();
  if (weekday === 0 || weekday === 6) return [];
  return events.map((id) => {
    const event = NEWS_EVENTS[id];
    const localAsUtc = dayStart + (event.hour * 60 + event.minute) * MINUTE;
    // The zone's offset on that day, read at midday UTC, which is after any 01:00-03:00 clock change.
    return localAsUtc - offsetMs(event.zone, dayStart + DAY / 2);
  });
}

/**
 * A fast check for a trade decision at `decisionMs`: true when it falls inside
 * the window from `minutesBefore` before to `minutesAfter` after a chosen release.
 */
export function newsBlackout({ events, minutesBefore, minutesAfter }) {
  const cache = new Map();
  return (decisionMs) => {
    const dayStart = Math.floor(decisionMs / DAY) * DAY;
    let instants = cache.get(dayStart);
    if (!instants) {
      instants = releaseInstants(events, dayStart);
      cache.set(dayStart, instants);
    }
    for (const at of instants) {
      if (decisionMs >= at - minutesBefore * MINUTE && decisionMs <= at + minutesAfter * MINUTE) return true;
    }
    return false;
  };
}

export function describeNewsFilter({ events, minutesBefore, minutesAfter }) {
  const names = events.map((id) => NEWS_EVENTS[id].label).join("; ");
  return `Do not enter from ${minutesBefore} minutes before to ${minutesAfter} minutes after: ${names}. These are the usual release times on every weekday, not a calendar of actual events.`;
}
