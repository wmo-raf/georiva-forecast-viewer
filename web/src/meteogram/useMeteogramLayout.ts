import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import type { ForecastPoint } from "./types";
import { fitRows, formatTickValue, linearScale } from "./scale";
import { monotonePath, type XY } from "./path";
import { nearestPointIndex } from "./normalize";
import { daylightSpans } from "./sun";
import { dayKey, formatHourLabel } from "./timeAxis";
import {
  buildTimeLayout,
  decimateByPixels,
  isLabelPoint,
  type DayHeaderLayout,
  type HourTickLayout,
} from "./timeLayout";

export interface MeteogramLayoutOptions {
  /** Total SVG width in px (the viewBox width). */
  width: number;
  timeZone: string;
  locale: string;
  dayHeaderHeight: number;
  hourTickHeight: number;
  /** One row's height, in both panels: every row of the chart is this tall. */
  rowHeight: number;
  /** Rows in the temperature and precipitation panel; the top ones are kept for the weather icons. */
  tempRows: number;
  /** Rows in the wind panel. */
  windRows: number;
  gapHeight: number;
  axisGutter: number;
  axisGutterRight: number;
  bottomPadding: number;
  windArrowRowHeight: number;
  iconSize: number;
  iconGap: number;
  /** Hourly steps get a label or an icon only on local hours that are a multiple of this. */
  hourTickStrideHours: number;
  /** Minimum px between two hour labels. */
  minHourTickPx: number;
  /** A precipitation bar narrower than this carries no amount. */
  minPrecipLabelPx: number;
  /**
   * The forecast's point, for sunrise and sunset: the plot is cut into day and
   * night columns there. Without one the plot has no vertical lines.
   */
  location: { lat: number; lon: number } | null;
  /** Minimum px between two weather icons. */
  minIconSpacing: number;
  /** Minimum px between two wind arrows. */
  minArrowSpacing: number;
}

export const DEFAULT_METEOGRAM_OPTIONS: MeteogramLayoutOptions = {
  width: 900,
  timeZone: "UTC",
  locale: "en",
  dayHeaderHeight: 24,
  hourTickHeight: 20,
  rowHeight: 20,
  tempRows: 7,
  windRows: 3,
  gapHeight: 36,
  axisGutter: 46,
  axisGutterRight: 42,
  bottomPadding: 14,
  windArrowRowHeight: 20,
  iconSize: 32,
  iconGap: 6,
  hourTickStrideHours: 3,
  minHourTickPx: 28,
  minPrecipLabelPx: 20,
  location: null,
  minIconSpacing: 34, // icon size + 2px: 6-hourly steps at ~6 px/h land just above this
  minArrowSpacing: 24,
};

export interface AxisTickLayout {
  value: number;
  y: number;
  label: string;
}

export interface PrecipBarLayout {
  t: number;
  x: number;
  width: number;
  y: number;
  height: number;
  /** The period's total, in mm. */
  amount: number;
  min: number | null;
  max: number | null;
  /** The amount as printed over the bar, or null where the bar is too narrow to hold it. */
  label: string | null;
  /** The label's baseline. */
  labelY: number;
  /** The label sits inside the bar's top, because above it would reach the icon rows. */
  labelInside: boolean;
}

export interface SymbolLayout {
  t: number;
  x: number;
  y: number;
  symbolCode: string;
}

export interface WindArrowLayout {
  t: number;
  x: number;
  direction: number;
}

/** One day or night column of the plot, between a sunrise and a sunset. */
export interface DaylightColumn {
  x: number;
  width: number;
  night: boolean;
}

/** Steps tried for each axis, finest first (`fitRows`). */
const TEMP_STEPS = [1, 2, 4, 5, 10];
/** Starting at 1 mm: the axis is never shorter than 0–7 mm, so light rain draws short. */
const PRECIP_STEPS = [1, 2, 5, 10];

/** Totals under this draw no bar: met.no reports in tenths, and less is dry. */
const PRECIP_TRACE_MM = 0.1;

/** An amount as a bar's label: a tenth under 10 mm, whole above. */
function formatAmount(mm: number): string {
  return mm < 10 ? mm.toFixed(1) : String(Math.round(mm));
}
const WIND_STEPS = [1, 2, 5, 10];

export interface MeteogramLayout {
  points: readonly ForecastPoint[];
  width: number;
  totalHeight: number;
  t0: number;
  t1: number;
  plotLeft: number;
  plotRight: number;
  axisGutter: number;
  axisGutterRight: number;
  dayHeaderHeight: number;
  hourTickHeight: number;
  topGraphTop: number;
  topGraphBottom: number;
  bottomGraphTop: number;
  bottomGraphBottom: number;
  xAt: (t: number) => number;
  timeAt: (x: number) => number;
  dayHeaders: DayHeaderLayout[];
  dayDividers: { t: number; x: number }[];
  hourTicks: HourTickLayout[];
  /** The plot cut at every sunrise and sunset; empty without a location. */
  daylight: DaylightColumn[];
  /** x of every sunrise and sunset inside the plot: the grid's vertical lines. */
  sunLines: number[];
  temperaturePath: string;
  tempZeroY: number | null;
  windSpeedPath: string;
  windGustPath: string | null;
  precipBars: PrecipBarLayout[];
  symbolTicks: SymbolLayout[];
  windArrowTicks: WindArrowLayout[];
  windArrowRowCenterY: number;
  iconSize: number;
  tempAxisTicks: AxisTickLayout[];
  precipAxisTicks: AxisTickLayout[];
  windAxisTicks: AxisTickLayout[];
}

type Key = "temperature" | "windSpeed" | "windGust";

/** A curve through the points that have a value (`monotonePath`); a missing value starts a new sub-path. */
function segmentedPath(
  points: readonly ForecastPoint[],
  key: Key,
  xAt: (t: number) => number,
  yAt: (v: number) => number,
): string {
  const parts: string[] = [];
  let run: XY[] = [];
  const flush = () => {
    if (run.length) parts.push(monotonePath(run));
    run = [];
  };
  for (const p of points) {
    const v = p[key];
    if (v == null) flush();
    else run.push({ x: xAt(p.t), y: yAt(v) });
  }
  flush();
  return parts.join(" ");
}

/** A label on every row line of an axis fitted by `fitRows`. */
function rowTicks(
  axis: { lo: number; step: number },
  rows: number,
  yAt: (v: number) => number,
  fmt: (v: number, step: number) => string,
): AxisTickLayout[] {
  return Array.from({ length: rows + 1 }, (_, i) => {
    const value = Math.round((axis.lo + i * axis.step) * 1e9) / 1e9 + 0;
    return { value, y: yAt(value), label: fmt(value, axis.step) };
  });
}

export function buildMeteogramLayout(
  points: readonly ForecastPoint[],
  userOptions: Partial<MeteogramLayoutOptions> = {},
): MeteogramLayout | null {
  if (points.length < 2) return null;
  const o = { ...DEFAULT_METEOGRAM_OPTIONS, ...userOptions };
  const first = points[0] as ForecastPoint;
  const last = points[points.length - 1] as ForecastPoint;

  const time = buildTimeLayout({
    t0: first.t,
    t1: last.t,
    width: o.width,
    gutterLeft: o.axisGutter,
    gutterRight: o.axisGutterRight,
    timeZone: o.timeZone,
    locale: o.locale,
  });
  const { xAt, plotRight } = time;

  const topGraphTop = o.dayHeaderHeight + o.hourTickHeight;
  const topGraphBottom = topGraphTop + o.tempRows * o.rowHeight;
  const bottomGraphTop = topGraphBottom + o.gapHeight;
  const bottomGraphBottom = bottomGraphTop + o.windRows * o.rowHeight;
  const windArrowRowTop = bottomGraphBottom + o.bottomPadding;
  const windArrowRowCenterY = windArrowRowTop + o.windArrowRowHeight / 2;
  const totalHeight = windArrowRowTop + o.windArrowRowHeight;

  // Every axis is whole rows of one height, each row line a whole step. The
  // temperature keeps rows clear above its peak for the icons that ride it.
  const iconRows = Math.ceil((o.iconSize + o.iconGap) / o.rowHeight);
  const temps = points.map((p) => p.temperature).filter((v): v is number => v != null);
  const tempAxis = fitRows(temps.length ? Math.min(...temps) : 0, temps.length ? Math.max(...temps) : 1, {
    rows: o.tempRows,
    steps: TEMP_STEPS,
    headroomRows: iconRows,
  });
  const tempY = linearScale([tempAxis.lo, tempAxis.hi], [topGraphBottom, topGraphTop]);
  const tempZeroY = tempAxis.lo <= 0 && tempAxis.hi >= 0 ? tempY(0) : null;

  // Precipitation shares the temperature panel's rows, zero-based, so its labels sit on the same lines.
  const precipPeak = Math.max(0, ...points.flatMap((p) => [p.precipitation ?? 0, p.precipitationMax ?? 0]));
  const precipAxis = fitRows(0, precipPeak, { rows: o.tempRows, steps: PRECIP_STEPS, zeroBased: true });
  const precipY = linearScale([0, precipAxis.hi], [topGraphBottom, topGraphTop]);

  // Wind has its own panel, zero-based.
  const windPeak = Math.max(0, ...points.flatMap((p) => [p.windSpeed ?? 0, p.windGust ?? 0]));
  const windAxis = fitRows(0, windPeak, { rows: o.windRows, steps: WIND_STEPS, zeroBased: true });
  const windY = linearScale([0, windAxis.hi], [bottomGraphBottom, bottomGraphTop]);

  const hasWindGust = points.some((p) => p.windGust != null);

  // A bar covers the period it describes (1h or 6h), with a small gap on each side.
  // A bar's amount is printed above it, or just inside its top where above
  // would reach the icon rows; a bar too narrow for the number goes without.
  const iconRowsBottom = topGraphTop + iconRows * o.rowHeight;
  const LABEL_HEIGHT = 9;
  const precipBars: PrecipBarLayout[] = points
    .filter(
      (p): p is ForecastPoint & { precipitation: number } =>
        p.precipitation != null && p.precipitation >= PRECIP_TRACE_MM && p.t < last.t,
    )
    .map((p) => {
      const left = xAt(p.t);
      const right = Math.min(xAt(p.t + p.periodMs), plotRight);
      const slot = Math.max(right - left, 0);
      const gap = Math.min(slot * 0.15, 2);
      const y = precipY(p.precipitation);
      const width = Math.max(slot - gap * 2, 1);
      const above = y - 3;
      const labelInside = above - LABEL_HEIGHT < iconRowsBottom;
      return {
        t: p.t,
        x: left + gap,
        width,
        y,
        height: Math.max(topGraphBottom - y, 0),
        amount: p.precipitation,
        min: p.precipitationMin,
        max: p.precipitationMax,
        label: width >= o.minPrecipLabelPx ? formatAmount(p.precipitation) : null,
        labelY: labelInside ? y + LABEL_HEIGHT + 2 : above,
        labelInside,
      };
    });

  const candidates = points.filter((p) => isLabelPoint(p, o.timeZone, o.hourTickStrideHours));

  // Hour labels name forecast times, never a round hour no value is at;
  // the first label of each local day is the bold one.
  const hourTicks: HourTickLayout[] = decimateByPixels(
    candidates.map((p) => ({ t: p.t, x: xAt(p.t), label: formatHourLabel(p.t, o.timeZone, o.locale) })),
    o.minHourTickPx,
  ).map((tick, i, kept) => ({
    ...tick,
    isDayStart: i === 0 || dayKey(tick.t, o.timeZone) !== dayKey(kept[i - 1]!.t, o.timeZone),
  }));

  // Day and night columns, cut at the point's sunrise and sunset.
  const daylight: DaylightColumn[] = o.location
    ? daylightSpans(first.t, last.t, o.location.lat, o.location.lon).map((span) => ({
        x: xAt(span.start),
        width: xAt(span.end) - xAt(span.start),
        night: span.night,
      }))
    : [];

  const symbolTicks = decimateByPixels(
    candidates
      .filter((p) => p.symbolCode != null && p.temperature != null)
      .map((p) => {
        const curveY = tempY(p.temperature as number);
        return {
          t: p.t,
          x: xAt(p.t),
          y: Math.max(topGraphTop + o.iconSize / 2, curveY - o.iconGap - o.iconSize / 2),
          symbolCode: p.symbolCode as string,
        };
      }),
    o.minIconSpacing,
  );

  const windArrowTicks = decimateByPixels(
    candidates
      .filter((p) => p.windDirection != null)
      .map((p) => ({ t: p.t, x: xAt(p.t), direction: p.windDirection as number })),
    o.minArrowSpacing,
  );

  return {
    points,
    width: o.width,
    totalHeight,
    t0: time.t0,
    t1: time.t1,
    plotLeft: time.plotLeft,
    plotRight,
    axisGutter: o.axisGutter,
    axisGutterRight: o.axisGutterRight,
    dayHeaderHeight: o.dayHeaderHeight,
    hourTickHeight: o.hourTickHeight,
    topGraphTop,
    topGraphBottom,
    bottomGraphTop,
    bottomGraphBottom,
    xAt,
    timeAt: time.timeAt,
    dayHeaders: time.dayHeaders,
    dayDividers: time.dayDividers,
    hourTicks,
    daylight,
    sunLines: daylight.slice(1).map((c) => c.x),
    temperaturePath: segmentedPath(points, "temperature", xAt, tempY),
    tempZeroY,
    windSpeedPath: segmentedPath(points, "windSpeed", xAt, windY),
    windGustPath: hasWindGust ? segmentedPath(points, "windGust", xAt, windY) : null,
    precipBars,
    symbolTicks,
    windArrowTicks,
    windArrowRowCenterY,
    iconSize: o.iconSize,
    tempAxisTicks: rowTicks(tempAxis, o.tempRows, tempY, (v) => `${v}°`),
    precipAxisTicks: rowTicks(precipAxis, o.tempRows, precipY, formatTickValue),
    windAxisTicks: rowTicks(windAxis, o.windRows, windY, formatTickValue),
  };
}

/**
 * Reactive wrapper: recomputes whenever the points or any option change
 * (including `width`, which the prototype read only once).
 */
export function useMeteogramLayout(
  points: MaybeRefOrGetter<readonly ForecastPoint[]>,
  options: MaybeRefOrGetter<Partial<MeteogramLayoutOptions>> = {},
): {
  layout: ComputedRef<MeteogramLayout | null>;
  indexAtX: (x: number) => number | null;
} {
  const layout = computed(() => buildMeteogramLayout(toValue(points), toValue(options)));

  function indexAtX(x: number): number | null {
    const l = layout.value;
    if (!l) return null;
    const t = Math.min(Math.max(l.timeAt(x), l.t0), l.t1);
    const i = nearestPointIndex(l.points, t);
    return i < 0 ? null : i;
  }

  return { layout, indexAtX };
}
