import type { ForecastPoint } from "./types";
import type { Labels } from "./labels";
import { HOUR_MS } from "./timeAxis";

export interface TooltipRow {
  label: string;
  value: string;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

function num(value: number, locale: string, maxDecimals = 1): string {
  const key = `${locale}|${maxDecimals}`;
  let fmt = numberFormats.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: maxDecimals });
    numberFormats.set(key, fmt);
  }
  return fmt.format(value);
}

const DASH = "–";

export function meteogramRows(point: ForecastPoint, labels: Labels, locale: string): TooltipRow[] {
  const { precipitation, precipitationMin, precipitationMax, windSpeed, windGust, temperature } = point;

  const precip =
    precipitation == null
      ? DASH
      : precipitationMin != null && precipitationMax != null && precipitationMin !== precipitationMax
        ? `${num(precipitationMin, locale)}${DASH}${num(precipitationMax, locale)}${labels.unitPrecipitation}`
        : `${num(precipitation, locale)}${labels.unitPrecipitation}`;
  // A 6-hour bar is a 6-hour total; say so, or it reads as 6x a rainy hour.
  const period =
    precipitation != null && point.periodMs > HOUR_MS ? ` / ${Math.round(point.periodMs / HOUR_MS)} h` : "";

  const wind =
    windSpeed == null
      ? DASH
      : `${num(windSpeed, locale)}${labels.unitWind}` +
        (windGust != null ? ` (${labels.gust.toLowerCase()} ${num(windGust, locale)})` : "");

  return [
    {
      label: labels.temperature,
      value: temperature == null ? DASH : `${num(temperature, locale)}${labels.unitTemperature}`,
    },
    { label: labels.precipitation, value: precip + period },
    { label: labels.wind, value: wind },
  ];
}
