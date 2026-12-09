/**
 * Types for a MET Norway / Forti point forecast (ForecastJSON), plus the
 * normalized point shape the layout code works with. Only what the meteogram
 * draws: Forti publishes total cloud cover, not the layered fields a cloud
 * band would need.
 * Reference: https://api.met.no/doc/ForecastJSON
 */

export interface InstantDetails {
  air_temperature?: number;
  wind_speed?: number;
  wind_speed_of_gust?: number;
  wind_from_direction?: number;
}

export interface PeriodDetails {
  precipitation_amount?: number;
  precipitation_amount_min?: number;
  precipitation_amount_max?: number;
}

export interface Period {
  summary?: { symbol_code?: string };
  details?: PeriodDetails;
}

export interface TimeseriesEntry {
  /** ISO 8601, UTC (e.g. "2026-09-16T12:00:00Z") */
  time: string;
  data: {
    instant?: { details?: InstantDetails };
    next_1_hours?: Period;
    next_6_hours?: Period;
    next_12_hours?: Period;
  };
}

export interface ForecastJSON {
  type?: string;
  geometry?: { type: string; coordinates: number[] };
  properties: {
    meta?: Record<string, unknown>;
    timeseries: TimeseriesEntry[];
  };
}

/** One forecast step after normalization. Times are epoch milliseconds. */
export interface ForecastPoint {
  /** Epoch ms of the instant this point describes. */
  t: number;
  /** How long the precipitation and symbol of this point cover, in ms. */
  periodMs: number;
  temperature: number | null;
  windSpeed: number | null;
  windGust: number | null;
  windDirection: number | null;
  /** null when the payload has no precipitation value for this step (not the same as 0). */
  precipitation: number | null;
  precipitationMin: number | null;
  precipitationMax: number | null;
  symbolCode: string | null;
}

/** Maps a met.no symbol_code to an image URL, or null when there is no icon. */
export type IconResolver = (symbolCode: string) => string | null;
