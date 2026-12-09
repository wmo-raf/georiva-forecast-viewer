import type { ForecastJSON, InstantDetails, Period, TimeseriesEntry } from "./types";

const HOUR_MS = 3_600_000;

export interface MockForecastOptions {
  /** First timestamp (ISO). Default: a fixed date so screenshots and tests are stable. */
  start?: string;
  /** Hourly steps for this many hours, as met.no does for the first ~2.5 days. */
  hourlyHours?: number;
  /** Total span; after `hourlyHours` the series continues in 6-hour steps. */
  totalHours?: number;
  /** UTC hours treated as daylight, for _day / _night symbol suffixes. */
  daylightUtcHours?: [number, number];
}

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Smooth, deterministic pseudo-weather as a function of hours since start. */
function weatherAt(h: number) {
  const hourOfDay = (((h + 12) % 24) + 24) % 24; // start is 12:00Z
  const diurnal = Math.sin(((hourOfDay - 9) / 24) * Math.PI * 2); // peaks ~15:00Z
  const synoptic = Math.sin(h / 31) + 0.5 * Math.sin(h / 13 + 1);

  const temperature = 19 + 5 * diurnal + 1.5 * synoptic;
  const windSpeed = clamp(4 + 2.2 * Math.sin(h / 9 + 2) + 1.2 * diurnal, 0.4, 14);
  const windGust = windSpeed * (1.35 + 0.15 * Math.sin(h / 5));
  const windDir = (((200 + 70 * Math.sin(h / 17) + h * 0.8) % 360) + 360) % 360;

  const wet = clamp(0.55 * Math.sin(h / 11 - 0.5) + 0.45 * diurnal + 0.1, 0, 1);
  const precip = round(Math.max(0, wet - 0.35) * 5.5, 1); // mm in the hour

  const high = clamp(55 + 45 * Math.sin(h / 23 + 0.4), 0, 100);
  const middle = clamp(35 + 40 * Math.sin(h / 14 + 2.1), 0, 100);
  const low = clamp(30 + 45 * wet + 20 * Math.sin(h / 8), 0, 100);
  const fog = hourOfDay >= 21 || hourOfDay <= 3 ? clamp(40 * Math.max(0, Math.sin(h / 19 + 0.6)), 0, 100) : 0;

  return { temperature, windSpeed, windGust, windDir, precip, high, middle, low, fog };
}

function symbolFor(precip: number, cloud: number, isDay: boolean): string {
  const suffix = isDay ? "_day" : "_night";
  if (precip >= 2.5) return "rainshowers" + suffix;
  if (precip >= 0.3) return "lightrainshowers" + suffix;
  if (cloud >= 85) return "cloudy";
  if (cloud >= 55) return "partlycloudy" + suffix;
  if (cloud >= 25) return "fair" + suffix;
  return "clearsky" + suffix;
}

/**
 * A MET Norway-shaped point forecast with the awkward real-world property that
 * resolution changes: hourly first, then 6-hourly with only next_6_hours and
 * next_12_hours blocks. Use it for the demo and as a fixture in tests.
 */
export function createMockForecast(options: MockForecastOptions = {}): ForecastJSON {
  const { start = "2026-12-09T12:00:00Z", hourlyHours = 60, totalHours = 180, daylightUtcHours = [3, 15] } = options;
  const t0 = Date.parse(start);
  const isDayAt = (utcHour: number) => utcHour >= daylightUtcHours[0] && utcHour < daylightUtcHours[1];

  const offsets: number[] = [];
  for (let h = 0; h <= hourlyHours; h++) offsets.push(h);
  for (let h = hourlyHours + 6; h <= totalHours; h += 6) offsets.push(h);

  const sumPrecip = (from: number, hours: number) => {
    let sum = 0;
    for (let i = 0; i < hours; i++) sum += weatherAt(from + i).precip;
    return round(sum, 1);
  };

  const period = (from: number, hours: number): Period => {
    const mid = from + hours / 2;
    const w = weatherAt(mid);
    const utcHour = new Date(t0 + mid * HOUR_MS).getUTCHours();
    const amount = sumPrecip(from, hours);
    return {
      summary: {
        symbol_code: symbolFor(
          hours === 1 ? w.precip : amount / hours,
          (w.high + w.middle + w.low) / 3,
          isDayAt(utcHour),
        ),
      },
      details: {
        precipitation_amount: amount,
        precipitation_amount_min: round(amount * 0.4, 1),
        precipitation_amount_max: round(amount * 1.7, 1),
      },
    };
  };

  const timeseries: TimeseriesEntry[] = offsets.map((h, i) => {
    const w = weatherAt(h);
    const details: InstantDetails = {
      air_temperature: round(w.temperature),
      wind_speed: round(w.windSpeed),
      wind_speed_of_gust: round(w.windGust),
      wind_from_direction: Math.round(w.windDir),
    };
    const isLast = i === offsets.length - 1;
    const hourly = h <= hourlyHours;
    const data: TimeseriesEntry["data"] = { instant: { details } };
    if (!isLast) {
      if (hourly) data.next_1_hours = period(h, 1);
      data.next_6_hours = period(h, 6);
      data.next_12_hours = period(h, 12);
    }
    return { time: new Date(t0 + h * HOUR_MS).toISOString().replace(".000Z", "Z"), data };
  });

  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [36.82, -1.29, 1795] },
    properties: { meta: { note: "mock data" }, timeseries },
  };
}
