import { HOUR_MS, dayBoundaries, formatDayLabel, formatHourLabel, getZonedParts, localHourTicks } from "./timeAxis";
import type { ForecastPoint } from "./types";

export interface TimeLayoutInput {
  t0: number;
  t1: number;
  width: number;
  gutterLeft: number;
  gutterRight: number;
  timeZone: string;
  locale: string;
  /** Base spacing of hour labels in local hours. It widens automatically when the chart is narrow. */
  hourTickStrideHours: number;
  /** Minimum horizontal distance between hour labels. */
  minHourTickPx?: number;
  /** A day label is hidden when its day is narrower than this. */
  minDayLabelPx?: number;
}

export interface HourTickLayout {
  t: number;
  x: number;
  label: string;
  isDayStart: boolean;
}

export interface DayHeaderLayout {
  t: number;
  x: number;
  /** Width of this day's span on the chart, in px. */
  width: number;
  label: string;
  showLabel: boolean;
}

export interface TimeLayout {
  t0: number;
  t1: number;
  plotLeft: number;
  plotRight: number;
  plotWidth: number;
  xAt: (t: number) => number;
  timeAt: (x: number) => number;
  hourTicks: HourTickLayout[];
  /** One entry per local day, starting with the day the chart begins in. */
  dayHeaders: DayHeaderLayout[];
  /** x of every day change after the first. */
  dayDividers: { t: number; x: number }[];
}

const STRIDE_MULTIPLIERS = [1, 2, 4, 8];

/** The meteogram's x axis: time, not index. */
export function buildTimeLayout(input: TimeLayoutInput): TimeLayout {
  const { t0, t1, width, gutterLeft, gutterRight, timeZone, locale } = input;
  const minHourTickPx = input.minHourTickPx ?? 28;
  const minDayLabelPx = input.minDayLabelPx ?? 44;

  const plotLeft = gutterLeft;
  const plotRight = Math.max(width - gutterRight, plotLeft + 1);
  const plotWidth = plotRight - plotLeft;
  const span = Math.max(t1 - t0, 1);

  const xAt = (t: number) => plotLeft + ((t - t0) / span) * plotWidth;
  const timeAt = (x: number) => t0 + ((x - plotLeft) / plotWidth) * span;

  // Widen the hour stride (3h -> 6h -> 12h ...) until the labels have room.
  const pxPerHour = plotWidth / (span / HOUR_MS);
  const baseStride = Math.max(1, Math.round(input.hourTickStrideHours));
  const multiplier =
    STRIDE_MULTIPLIERS.find((m) => pxPerHour * baseStride * m >= minHourTickPx) ??
    (STRIDE_MULTIPLIERS[STRIDE_MULTIPLIERS.length - 1] as number);
  const stride = baseStride * multiplier;

  const boundaries = dayBoundaries(t0, t1, timeZone);
  const boundarySet = new Set(boundaries.map((b) => b.t));

  const hourTicks = localHourTicks(t0, t1, timeZone, stride).map((h) => ({
    t: h.t,
    x: xAt(h.t),
    label: formatHourLabel(h.t, timeZone, locale),
    isDayStart: boundarySet.has(h.t),
  }));

  const starts = [t0, ...boundaries.map((b) => b.t)];
  const dayHeaders = starts.map((t, i) => {
    const x = xAt(t);
    const nextX = i + 1 < starts.length ? xAt(starts[i + 1] as number) : plotRight;
    const w = nextX - x;
    return {
      t,
      x,
      width: w,
      label: formatDayLabel(t, timeZone, locale),
      showLabel: w >= minDayLabelPx,
    };
  });

  return {
    t0,
    t1,
    plotLeft,
    plotRight,
    plotWidth,
    xAt,
    timeAt,
    hourTicks,
    dayHeaders,
    dayDividers: boundaries.map((b) => ({ t: b.t, x: xAt(b.t) })),
  };
}

/**
 * Points that are good places for an icon or arrow: whole local hours that
 * are a multiple of `strideHours`, plus every coarse (6h or longer) step,
 * which is not on the hourly grid in zones with odd offsets.
 */
export function isLabelPoint(point: ForecastPoint, timeZone: string, strideHours: number): boolean {
  if (point.periodMs >= 6 * HOUR_MS) return true;
  const { hour, minute } = getZonedParts(point.t, timeZone);
  return minute === 0 && hour % Math.max(1, Math.round(strideHours)) === 0;
}

/** Keep items left to right, dropping any that sit closer than `minSpacing` px to the last kept one. */
export function decimateByPixels<T extends { x: number }>(items: readonly T[], minSpacing: number): T[] {
  const out: T[] = [];
  let lastX = -Infinity;
  for (const item of items) {
    if (item.x - lastX >= minSpacing) {
      out.push(item);
      lastX = item.x;
    }
  }
  return out;
}
