/**
 * Sunrise and sunset at a point, for the meteogram's day and night columns.
 *
 * The sunrise equation (as NOAA and Wikipedia give it): the solar transit for
 * the day, the sun's declination then, and the hour angle at which its upper
 * limb meets the horizon, refraction included (−0.833°). Good to about a
 * minute anywhere on Earth this century — far finer than a chart column —
 * with no dependency and no time-zone arithmetic: everything is in UTC
 * milliseconds, and local time is only how the chart labels it.
 */

const DAY_MS = 86_400_000;
const J1970 = 2440587.5;
const J2000 = 2451545;
const RAD = Math.PI / 180;

const toJulian = (ms: number) => ms / DAY_MS + J1970;
const fromJulian = (j: number) => Math.round((j - J1970) * DAY_MS);

export type SunDay =
  | { kind: "rises"; sunrise: number; sunset: number }
  /** The sun stays up all day (polar day). */
  | { kind: "day" }
  /** The sun stays down all day (polar night). */
  | { kind: "night" };

/** The solar day whose transit is nearest `ms` at longitude `lon`, as a day number since J2000. */
function solarDayNear(ms: number, lon: number): number {
  return Math.round(toJulian(ms) - J2000 - 0.0009 + lon / 360);
}

function sunOnDay(n: number, lat: number, lon: number): SunDay {
  const jStar = n + 0.0009 - lon / 360;
  const m = (357.5291 + 0.98560028 * jStar) % 360;
  const c = 1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD);
  const lambda = (m + c + 180 + 102.9372) % 360;
  const transit = J2000 + jStar + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDecl = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDecl = Math.cos(Math.asin(sinDecl));
  const cosHour = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDecl) / (Math.cos(lat * RAD) * cosDecl);
  if (cosHour > 1) return { kind: "night" };
  if (cosHour < -1) return { kind: "day" };
  const half = Math.acos(cosHour) / RAD / 360;
  return { kind: "rises", sunrise: fromJulian(transit - half), sunset: fromJulian(transit + half) };
}

/** The sunrise and sunset of the solar day nearest `ms` (UTC milliseconds) at a point. */
export function sunTimes(ms: number, lat: number, lon: number): SunDay {
  return sunOnDay(solarDayNear(ms, lon), lat, lon);
}

export interface DaylightSpan {
  start: number;
  end: number;
  night: boolean;
}

/**
 * [t0, t1] cut at every sunrise and sunset, each piece day or night: the
 * meteogram's columns. Contiguous, alternating, and covering the range end to
 * end; a range with no sunrise or sunset in it (a polar day or night, or a
 * short range) is one span.
 */
export function daylightSpans(t0: number, t1: number, lat: number, lon: number): DaylightSpan[] {
  if (!(t1 > t0)) return [];
  const events: { t: number; sets: boolean }[] = [];
  for (let n = solarDayNear(t0, lon) - 1; n <= solarDayNear(t1, lon) + 1; n++) {
    const day = sunOnDay(n, lat, lon);
    if (day.kind !== "rises") continue;
    events.push({ t: day.sunrise, sets: false }, { t: day.sunset, sets: true });
  }
  events.sort((a, b) => a.t - b.t);

  /** Night at `t`: after a sunset, before a sunrise, or a polar night with neither. */
  const nightAt = (t: number): boolean => {
    const before = events.filter((e) => e.t <= t).at(-1);
    if (before) return before.sets;
    const after = events.find((e) => e.t > t);
    if (after) return !after.sets;
    return sunTimes(t, lat, lon).kind === "night";
  };

  const cuts = [t0, ...events.map((e) => e.t).filter((t) => t > t0 && t < t1), t1];
  const spans: DaylightSpan[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [start, end] = [cuts[i]!, cuts[i + 1]!];
    const night = nightAt((start + end) / 2);
    const last = spans.at(-1);
    // Two events a moment apart on a day the sun barely clears the horizon leave
    // neighbours of one kind; they are one column.
    if (last && last.night === night) last.end = end;
    else spans.push({ start, end, night });
  }
  return spans;
}
