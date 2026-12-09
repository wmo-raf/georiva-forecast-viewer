/**
 * Time zone aware helpers. Everything is derived from Intl so it handles
 * half-hour offsets (Kolkata, Adelaide) and DST without a date library.
 */

export const HOUR_MS = 3_600_000;
export const MINUTE_MS = 60_000;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = partsFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(timeZone, fmt);
  }
  return fmt;
}

/** Wall-clock parts of instant `t` (epoch ms) in `timeZone`. */
export function getZonedParts(t: number, timeZone: string): ZonedParts {
  const out: ZonedParts = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 };
  for (const p of partsFormatter(timeZone).formatToParts(new Date(t))) {
    if (p.type in out) out[p.type as keyof ZonedParts] = Number(p.value);
  }
  return out;
}

/** A string that changes when the local calendar day changes. */
export function dayKey(t: number, timeZone: string): string {
  const p = getZonedParts(t, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

export interface HourTick {
  t: number;
  /** Local hour of day, 0-23. */
  hour: number;
}

export interface DayBoundary {
  /** First hourly tick of the new local day. */
  t: number;
}

/**
 * Hourly ticks on local whole hours inside [t0, t1], then filtered to those
 * whose local hour is a multiple of `strideHours`.
 */
export function localHourTicks(t0: number, t1: number, timeZone: string, strideHours = 1): HourTick[] {
  if (!(t1 >= t0)) return [];
  const stride = Math.max(1, Math.round(strideHours));
  const first = alignToLocalHour(Math.ceil(t0 / MINUTE_MS) * MINUTE_MS, timeZone);
  const ticks: HourTick[] = [];
  let t = first;
  for (let i = 0; t <= t1 && i < 5000; i++) {
    const { hour } = getZonedParts(t, timeZone);
    if (hour % stride === 0) ticks.push({ t, hour });
    t = alignToLocalHour(t + HOUR_MS, timeZone, false);
  }
  return ticks;
}

/** Move `t` forward to the next instant where the local minute and second are 0. */
function alignToLocalHour(t: number, timeZone: string, forward = true): number {
  const p = getZonedParts(t, timeZone);
  const intoHour = p.minute * MINUTE_MS + p.second * 1000;
  if (intoHour === 0) return t;
  // `forward` snaps up to the next hour; otherwise snaps down (used after a +1h step across DST changes)
  return forward ? t + (HOUR_MS - intoHour) : t - intoHour;
}

/**
 * Instants where the local calendar day changes, found by sampling every
 * hour. Works for zones where local midnight does not exist on some days.
 * The first sample is never reported.
 */
export function dayBoundaries(t0: number, t1: number, timeZone: string): DayBoundary[] {
  const hours = localHourTicks(t0, t1, timeZone, 1);
  const out: DayBoundary[] = [];
  let prev = dayKey(t0, timeZone);
  for (const h of hours) {
    const key = dayKey(h.t, timeZone);
    if (key !== prev) {
      out.push({ t: h.t });
      prev = key;
    }
  }
  return out;
}

const hourFormatters = new Map<string, Intl.DateTimeFormat>();

/** Short local hour label, e.g. "15" (24h) or "3 PM" depending on the locale. */
export function formatHourLabel(t: number, timeZone: string, locale: string): string {
  const key = `${locale}|${timeZone}`;
  let fmt = hourFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric" });
    hourFormatters.set(key, fmt);
  }
  return fmt.format(new Date(t));
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** Day label such as "Tue 16" (long form uses the full weekday). */
export function formatDayLabel(t: number, timeZone: string, locale: string, long = false): string {
  const key = `${locale}|${timeZone}|${long}`;
  let fmt = dayFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: long ? "long" : "short",
      day: "numeric",
    });
    dayFormatters.set(key, fmt);
  }
  return fmt.format(new Date(t));
}

const tooltipFormatters = new Map<string, Intl.DateTimeFormat>();

/** Full local date and time for tooltips. */
export function formatTooltipTime(t: number, timeZone: string, locale: string): string {
  const key = `${locale}|${timeZone}`;
  let fmt = tooltipFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    });
    tooltipFormatters.set(key, fmt);
  }
  return fmt.format(new Date(t));
}
