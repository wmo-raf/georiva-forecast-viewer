/**
 * Reading an instant on a wall clock in a named time zone.
 *
 * Forecast times arrive as UTC instants; the viewer shows them either in UTC
 * or in the visitor's own zone (`timeSettings.ts`). Everything that names a
 * day or a time of day reads it through here, so the strip's cells, its
 * playhead and its label always agree on which zone they are in.
 *
 * The zone is an IANA name (`"UTC"`, `"Africa/Nairobi"`), read through `Intl`
 * rather than the `Date`'s own local getters, so a test can name any zone
 * whatever machine it runs on.
 */

export interface WallClock {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  /** 0 for Sunday, as `Date.getDay`. */
  weekday: number;
  hours: number;
  minutes: number;
  /** How far this zone's clock is ahead of UTC at this instant, in minutes. */
  offset: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per zone: building one is costly, and the strip reads every step on each change. */
function formatter(zone: string): Intl.DateTimeFormat {
  let found = formatters.get(zone);
  if (!found) {
    found = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    formatters.set(zone, found);
  }
  return found;
}

export function wallClock(instant: string | Date, zone: string): WallClock {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  const parts: Record<string, number> = {};
  for (const part of formatter(zone).formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  // Some engines still write midnight as 24 under h23.
  const hours = parts.hour % 24;
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, hours, parts.minute);
  const minuteOfInstant = Math.floor(date.getTime() / 60_000) * 60_000;
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    weekday: new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay(),
    hours,
    minutes: parts.minute,
    offset: Math.round((asUtc - minuteOfInstant) / 60_000),
  };
}

/** An offset from UTC as people write it: `UTC+3`, `UTC+5:30`, `UTC-1`, `UTC+0`. */
export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const whole = Math.abs(minutes);
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

/** The browser's own zone, or UTC where it cannot say (or names one `Intl` cannot read). */
export function browserZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return "UTC";
    formatter(zone);
    return zone;
  } catch {
    return "UTC";
  }
}
