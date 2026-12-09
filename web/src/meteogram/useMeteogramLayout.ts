import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import type { ForecastPoint } from "./types";
import { linearScale, buildAxisTicks, resolveStride, formatTickValue } from "./scale";
import { monotonePath, type XY } from "./path";
import { nearestPointIndex } from "./normalize";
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
  topGraphHeight: number;
  gapHeight: number;
  bottomGraphHeight: number;
  axisGutter: number;
  axisGutterRight: number;
  bottomPadding: number;
  windArrowRowHeight: number;
  iconSize: number;
  iconGap: number;
  hourTickStrideHours: number;
  /** Fixed step of the temperature axis, in degrees. */
  tempStride: number;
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
  topGraphHeight: 140,
  gapHeight: 36,
  bottomGraphHeight: 70,
  axisGutter: 46,
  axisGutterRight: 42,
  bottomPadding: 14,
  windArrowRowHeight: 20,
  iconSize: 32,
  iconGap: 6,
  hourTickStrideHours: 3,
  tempStride: 4,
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
  min: number | null;
  max: number | null;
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

function axisTicks(
  min: number,
  max: number,
  yAt: (v: number) => number,
  opts: { stride?: number; targetTicks?: number },
  fmt: (v: number, stride: number) => string,
): AxisTickLayout[] {
  const stride = resolveStride(min, max, opts);
  return buildAxisTicks(min, max, { ...opts, stride }).map((value) => ({
    value,
    y: yAt(value),
    label: fmt(value, stride),
  }));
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
    hourTickStrideHours: o.hourTickStrideHours,
  });
  const { xAt, plotRight } = time;

  const topGraphTop = o.dayHeaderHeight + o.hourTickHeight;
  const topGraphBottom = topGraphTop + o.topGraphHeight;
  const bottomGraphTop = topGraphBottom + o.gapHeight;
  const bottomGraphBottom = bottomGraphTop + o.bottomGraphHeight;
  const windArrowRowTop = bottomGraphBottom + o.bottomPadding;
  const windArrowRowCenterY = windArrowRowTop + o.windArrowRowHeight / 2;
  const totalHeight = windArrowRowTop + o.windArrowRowHeight;

  // Temperature: headroom above the peak for the icons that ride the curve,
  // and a smaller cushion below so the line does not hug the bottom edge.
  const temps = points.map((p) => p.temperature).filter((v): v is number => v != null);
  const tempMin = temps.length ? Math.min(...temps) : 0;
  const tempMax = temps.length ? Math.max(...temps) : 1;
  const tempSpan = Math.max(tempMax - tempMin, 1);
  const bottomPad = tempSpan * 0.15;
  const roughPxPerUnit = o.topGraphHeight / (tempSpan + bottomPad * 2);
  const topPad = (o.iconSize + o.iconGap) / roughPxPerUnit;
  const tempDomain: [number, number] = [tempMin - bottomPad, tempMax + topPad];
  const tempY = linearScale(tempDomain, [topGraphBottom, topGraphTop]);
  const tempZeroY = tempDomain[0] <= 0 && tempDomain[1] >= 0 ? tempY(0) : null;

  // Precipitation shares the top graph, zero-based.
  const precipCeiling = Math.max(1, ...points.flatMap((p) => [p.precipitation ?? 0, p.precipitationMax ?? 0]));
  const precipY = linearScale([0, precipCeiling], [topGraphBottom, topGraphTop]);

  // Wind has its own graph, zero-based.
  const windCeiling = Math.max(1, ...points.flatMap((p) => [p.windSpeed ?? 0, p.windGust ?? 0]));
  const windY = linearScale([0, windCeiling], [bottomGraphBottom, bottomGraphTop]);

  const hasWindGust = points.some((p) => p.windGust != null);

  // A bar covers the period it describes (1h or 6h), with a small gap on each side.
  const precipBars: PrecipBarLayout[] = points
    .filter((p): p is ForecastPoint & { precipitation: number } => p.precipitation != null && p.t < last.t)
    .map((p) => {
      const left = xAt(p.t);
      const right = Math.min(xAt(p.t + p.periodMs), plotRight);
      const slot = Math.max(right - left, 0);
      const gap = Math.min(slot * 0.15, 2);
      const y = precipY(p.precipitation);
      return {
        t: p.t,
        x: left + gap,
        width: Math.max(slot - gap * 2, 1),
        y,
        height: Math.max(topGraphBottom - y, 0),
        min: p.precipitationMin,
        max: p.precipitationMax,
      };
    });

  const candidates = points.filter((p) => isLabelPoint(p, o.timeZone, o.hourTickStrideHours));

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
    hourTicks: time.hourTicks,
    temperaturePath: segmentedPath(points, "temperature", xAt, tempY),
    tempZeroY,
    windSpeedPath: segmentedPath(points, "windSpeed", xAt, windY),
    windGustPath: hasWindGust ? segmentedPath(points, "windGust", xAt, windY) : null,
    precipBars,
    symbolTicks,
    windArrowTicks,
    windArrowRowCenterY,
    iconSize: o.iconSize,
    tempAxisTicks: axisTicks(tempDomain[0], tempDomain[1], tempY, { stride: o.tempStride }, (v) => `${Math.round(v)}°`),
    precipAxisTicks: axisTicks(0, precipCeiling, precipY, { targetTicks: 3 }, formatTickValue),
    windAxisTicks: axisTicks(0, windCeiling, windY, { targetTicks: 3 }, formatTickValue),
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
