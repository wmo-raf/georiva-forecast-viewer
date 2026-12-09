import type { ForecastJSON, ForecastPoint, Period, TimeseriesEntry } from "./types";

const HOUR_MS = 3_600_000;

export interface NormalizeOptions {
  /** Only keep points up to this many hours after the first one. */
  hours?: number;
}

/**
 * Pick the shortest forecast period an entry offers. met.no switches from
 * hourly to 6-hourly steps a few days out, and later to 12-hour blocks only.
 */
function pickPeriod(entry: TimeseriesEntry): { period: Period | undefined; periodMs: number } {
  const { next_1_hours, next_6_hours, next_12_hours } = entry.data;
  if (next_1_hours) return { period: next_1_hours, periodMs: HOUR_MS };
  if (next_6_hours) return { period: next_6_hours, periodMs: 6 * HOUR_MS };
  if (next_12_hours) return { period: next_12_hours, periodMs: 12 * HOUR_MS };
  return { period: undefined, periodMs: HOUR_MS };
}

/**
 * Turn a ForecastJSON payload into sorted, normalized points. Entries with an
 * unparseable time are dropped. Missing precipitation stays null.
 */
export function normalizeForecast(
  forecast: ForecastJSON | null | undefined,
  { hours }: NormalizeOptions = {},
): ForecastPoint[] {
  const series = forecast?.properties?.timeseries;
  if (!series?.length) return [];

  const points: ForecastPoint[] = [];
  for (const entry of series) {
    const t = Date.parse(entry.time);
    if (Number.isNaN(t)) continue;
    const instant = entry.data?.instant?.details ?? {};
    const { period, periodMs } = pickPeriod(entry);
    const precip = period?.details ?? {};
    points.push({
      t,
      periodMs,
      temperature: instant.air_temperature ?? null,
      windSpeed: instant.wind_speed ?? null,
      windGust: instant.wind_speed_of_gust ?? null,
      windDirection: instant.wind_from_direction ?? null,
      precipitation: precip.precipitation_amount ?? null,
      precipitationMin: precip.precipitation_amount_min ?? null,
      precipitationMax: precip.precipitation_amount_max ?? null,
      symbolCode: period?.summary?.symbol_code ?? null,
    });
  }

  points.sort((a, b) => a.t - b.t);
  const first = points[0];
  if (hours == null || !first) return points;
  const limit = first.t + hours * HOUR_MS;
  return points.filter((p) => p.t <= limit);
}

/** Index of the point whose time is closest to `t`. Points must be sorted. */
export function nearestPointIndex(points: readonly ForecastPoint[], t: number): number {
  if (points.length === 0) return -1;
  if (t <= (points[0] as ForecastPoint).t) return 0;
  if (t >= (points[points.length - 1] as ForecastPoint).t) return points.length - 1;
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((points[mid] as ForecastPoint).t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo] as ForecastPoint;
  const b = points[hi] as ForecastPoint;
  return Math.abs(t - a.t) <= Math.abs(b.t - t) ? lo : hi;
}
