import { describe, expect, it } from "vitest";
import { ref, nextTick } from "vue";
import { createMockForecast } from "./mockForecast";
import { nearestPointIndex, normalizeForecast } from "./normalize";
import { buildMeteogramLayout, useMeteogramLayout } from "./useMeteogramLayout";
import type { ForecastJSON } from "./types";

const HOUR_MS = 3_600_000;
const forecast = createMockForecast();
const points = normalizeForecast(forecast);

describe("normalizeForecast", () => {
  it("returns [] for empty or missing input", () => {
    expect(normalizeForecast(null)).toEqual([]);
    expect(normalizeForecast({ properties: { timeseries: [] } })).toEqual([]);
  });

  it("keeps hourly then 6-hourly spacing and reports period lengths", () => {
    const gaps = new Set(points.slice(1).map((p, i) => p.t - (points[i] as { t: number }).t));
    expect(gaps).toEqual(new Set([HOUR_MS, 6 * HOUR_MS]));
    expect(points[0]?.periodMs).toBe(HOUR_MS);
    expect(points[points.length - 2]?.periodMs).toBe(6 * HOUR_MS);
  });

  it("limits by hours after the first point", () => {
    const limited = normalizeForecast(forecast, { hours: 24 });
    expect((limited[limited.length - 1] as { t: number }).t - (limited[0] as { t: number }).t).toBe(24 * HOUR_MS);
  });

  it("keeps missing precipitation null and tolerates bad times", () => {
    const f: ForecastJSON = {
      properties: {
        timeseries: [
          { time: "not a date", data: {} },
          { time: "2026-01-01T00:00:00Z", data: { instant: { details: { air_temperature: 1 } } } },
          {
            time: "2026-01-01T01:00:00Z",
            data: {
              instant: { details: { air_temperature: 2 } },
              next_12_hours: { summary: { symbol_code: "cloudy" } },
            },
          },
        ],
      },
    };
    const p = normalizeForecast(f);
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ precipitation: null, symbolCode: null });
    expect(p[1]).toMatchObject({ periodMs: 12 * HOUR_MS, symbolCode: "cloudy" });
  });

  it("sorts out-of-order entries", () => {
    const f: ForecastJSON = {
      properties: {
        timeseries: [
          { time: "2026-01-01T02:00:00Z", data: {} },
          { time: "2026-01-01T00:00:00Z", data: {} },
        ],
      },
    };
    expect(normalizeForecast(f).map((p) => p.t)).toEqual([
      Date.parse("2026-01-01T00:00:00Z"),
      Date.parse("2026-01-01T02:00:00Z"),
    ]);
  });
});

describe("nearestPointIndex", () => {
  it("finds the closest timestamp", () => {
    const t = (points[3] as { t: number }).t;
    expect(nearestPointIndex(points, t + 10 * 60_000)).toBe(3);
    expect(nearestPointIndex(points, t - 40 * 60_000)).toBe(2);
    expect(nearestPointIndex(points, 0)).toBe(0);
    expect(nearestPointIndex(points, Infinity)).toBe(points.length - 1);
    expect(nearestPointIndex([], 5)).toBe(-1);
  });
});

describe("buildMeteogramLayout", () => {
  const layout = buildMeteogramLayout(points, { width: 1000, timeZone: "Africa/Nairobi" })!;

  it("needs at least two points", () => {
    expect(buildMeteogramLayout(points.slice(0, 1))).toBeNull();
    expect(buildMeteogramLayout([])).toBeNull();
  });

  it("places x by time, not by index (6-hourly steps are 6x wider)", () => {
    const hourly = layout.xAt(points[1]!.t) - layout.xAt(points[0]!.t);
    const lastTwo = points.slice(-2);
    const sixHourly = layout.xAt(lastTwo[1]!.t) - layout.xAt(lastTwo[0]!.t);
    expect(sixHourly / hourly).toBeCloseTo(6, 5);
    expect(layout.xAt(points[0]!.t)).toBe(layout.plotLeft);
    expect(layout.xAt(points[points.length - 1]!.t)).toBeCloseTo(layout.plotRight, 5);
  });

  it("keeps everything inside the plot and below the frame", () => {
    for (const b of layout.precipBars) {
      expect(b.x).toBeGreaterThanOrEqual(layout.plotLeft);
      expect(b.x + b.width).toBeLessThanOrEqual(layout.plotRight + 1e-6);
      expect(b.y).toBeGreaterThanOrEqual(layout.topGraphTop - 1e-6);
    }
    for (const s of layout.symbolTicks) {
      expect(s.y - layout.iconSize / 2).toBeGreaterThanOrEqual(layout.topGraphTop - 1e-6);
    }
  });

  it("draws 6-hour precipitation bars wider than hourly ones", () => {
    const widths = layout.precipBars.map((b) => b.width);
    expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths) * 4);
  });

  it("never lets icons or arrows overlap", () => {
    const gaps = (xs: number[]) => xs.slice(1).map((x, i) => x - (xs[i] as number));
    expect(Math.min(...gaps(layout.symbolTicks.map((s) => s.x)))).toBeGreaterThanOrEqual(34);
    expect(Math.min(...gaps(layout.windArrowTicks.map((s) => s.x)))).toBeGreaterThanOrEqual(24);
  });

  it("thins icons out further when the chart is narrow", () => {
    const narrow = buildMeteogramLayout(points, { width: 420, timeZone: "Africa/Nairobi" })!;
    expect(narrow.symbolTicks.length).toBeLessThan(layout.symbolTicks.length);
    expect(narrow.hourTicks.length).toBeLessThan(layout.hourTicks.length);
  });

  it("puts day dividers on local midnight (Nairobi = 21:00Z)", () => {
    expect(layout.dayDividers.length).toBeGreaterThan(3);
    for (const d of layout.dayDividers) expect(new Date(d.t).getUTCHours()).toBe(21);
  });

  it("has one day header per day starting at the first point", () => {
    expect(layout.dayHeaders[0]?.t).toBe(points[0]!.t);
    expect(layout.dayHeaders.length).toBe(layout.dayDividers.length + 1);
  });

  it("produces labelled axis ticks on whole steps", () => {
    const step = layout.tempAxisTicks[1]!.value - layout.tempAxisTicks[0]!.value;
    expect([1, 2, 4, 5, 10]).toContain(step);
    expect(layout.tempAxisTicks.every((t) => Math.abs(t.value % step) === 0)).toBe(true);
    expect(layout.tempAxisTicks[0]?.label).toMatch(/°$/);
  });

  it("gives every row one height, 7 rows of temperature and 3 of wind", () => {
    const spacing = (ticks: { y: number }[]) => ticks.slice(1).map((t, i) => Math.abs(t.y - ticks[i]!.y));
    expect(layout.tempAxisTicks).toHaveLength(8);
    expect(layout.windAxisTicks).toHaveLength(4);
    for (const gap of [...spacing(layout.tempAxisTicks), ...spacing(layout.windAxisTicks)])
      expect(gap).toBeCloseTo(20, 6);
    expect(layout.windAxisTicks[0]!.value).toBe(0);
  });

  it("puts the precipitation labels on the temperature rows", () => {
    expect(layout.precipAxisTicks.map((t) => t.y)).toEqual(layout.tempAxisTicks.map((t) => t.y));
    expect(layout.precipAxisTicks[0]!.value).toBe(0);
    const tallest = Math.max(...points.map((p) => p.precipitation ?? 0));
    expect(layout.precipAxisTicks.at(-1)!.value).toBeGreaterThanOrEqual(tallest);
  });

  describe("precipitation", () => {
    const withRain = (mm: (i: number) => number | null) =>
      buildMeteogramLayout(
        points.map((p, i) => ({ ...p, precipitation: mm(i), precipitationMin: null, precipitationMax: null })),
        { width: 1000, timeZone: "Africa/Nairobi" },
      )!;

    it("never shrinks its axis below 7 mm, so light rain draws short", () => {
      const light = withRain(() => 0.4);
      expect(light.precipAxisTicks.map((t) => t.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      const bar = light.precipBars[0]!;
      expect(bar.height).toBeCloseTo((0.4 / 7) * 140, 6);
    });

    it("grows its axis in whole steps when a period is wetter than that", () => {
      expect(withRain((i) => (i === 10 ? 12 : 0)).precipAxisTicks.at(-1)!.value).toBe(14);
    });

    it("draws no bar for a trace under 0.1 mm", () => {
      const traces = withRain((i) => (i % 2 ? 0.05 : 0.3));
      expect(traces.precipBars.every((b) => b.amount >= 0.1)).toBe(true);
      expect(traces.precipBars.length).toBeGreaterThan(0);
    });

    it("prints each amount where the bar is wide enough to hold it", () => {
      const rain = withRain((i) => (i % 3 === 0 ? 2 : 0.4));
      const wide = rain.precipBars.filter((b) => b.width >= 20);
      const narrow = rain.precipBars.filter((b) => b.width < 20);
      expect(wide.length).toBeGreaterThan(0);
      expect(narrow.length).toBeGreaterThan(0);
      for (const b of wide) expect(b.label).toBe(b.amount < 10 ? b.amount.toFixed(1) : String(Math.round(b.amount)));
      for (const b of narrow) expect(b.label).toBeNull();
    });

    it("writes amounts with one decimal under 10 mm and whole above", () => {
      const rain = withRain((i) => (i === points.length - 3 ? 12.4 : i === points.length - 4 ? 0.4 : 0));
      expect(rain.precipBars.map((b) => b.label)).toEqual(["0.4", "12"]);
    });

    it("puts the amount above a short bar, and inside a bar that reaches the icon rows", () => {
      const rain = withRain((i) => (i === points.length - 3 ? 6.5 : i === points.length - 4 ? 0.4 : 0));
      const [short, tall] = rain.precipBars;
      expect(short!.labelY).toBeLessThan(short!.y);
      expect(tall!.labelY).toBeGreaterThan(tall!.y);
      expect(tall!.labelInside).toBe(true);
      // A number above its bar stays below the icon rows.
      expect(short!.labelInside).toBe(false);
      expect(short!.labelY - 9).toBeGreaterThanOrEqual(rain.topGraphTop + 2 * 20);
    });
  });

  it("keeps the icons in the rows above the highest temperature", () => {
    const peak = Math.max(...points.map((p) => p.temperature ?? -Infinity));
    const peakRow = layout.tempAxisTicks.findIndex((t) => t.value >= peak);
    expect(layout.tempAxisTicks.length - 1 - peakRow).toBeGreaterThanOrEqual(2);
  });

  it("labels hours at forecast times only, never overlapping", () => {
    const times = new Set(points.map((p) => p.t));
    for (const tick of layout.hourTicks) expect(times.has(tick.t)).toBe(true);
    const xs = layout.hourTicks.map((t) => t.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(28);
  });

  it("cuts the plot into day and night columns at the point's sunrise and sunset", () => {
    const located = buildMeteogramLayout(points, {
      width: 1000,
      timeZone: "Africa/Nairobi",
      location: { lat: -1.29, lon: 36.82 },
    })!;
    const columns = located.daylight;
    expect(columns.length).toBeGreaterThan(4);
    expect(columns[0]!.x).toBeCloseTo(located.plotLeft, 6);
    const last = columns.at(-1)!;
    expect(last.x + last.width).toBeCloseTo(located.plotRight, 6);
    for (let i = 1; i < columns.length; i++) expect(columns[i]!.night).toBe(!columns[i - 1]!.night);
    expect(located.sunLines).toEqual(columns.slice(1).map((c) => c.x));
    // Local midnight is night.
    const midnight = located.dayDividers[0]!.x;
    expect(columns.find((c) => c.x <= midnight && midnight < c.x + c.width)!.night).toBe(true);
  });

  it("draws no columns, and no vertical lines, without a location", () => {
    expect(layout.daylight).toEqual([]);
    expect(layout.sunLines).toEqual([]);
  });

  it("breaks the line at missing values instead of bridging them", () => {
    const gappy = points.map((p, i) => (i === 5 ? { ...p, temperature: null } : p));
    const l = buildMeteogramLayout(gappy, { width: 1000 })!;
    expect((l.temperaturePath.match(/M/g) ?? []).length).toBe(2);
  });

  it("draws every line as a curve", () => {
    const l = buildMeteogramLayout(points, { width: 1000 })!;
    expect(l.temperaturePath).toMatch(/C/);
    expect(l.windSpeedPath).toMatch(/C/);
    expect(l.windGustPath).toMatch(/C/);
  });

  it("survives a payload with no temperatures at all", () => {
    const none = points.map((p) => ({ ...p, temperature: null }));
    const l = buildMeteogramLayout(none, { width: 1000 })!;
    expect(l.temperaturePath).toBe("");
    expect(Number.isFinite(l.tempAxisTicks[0]?.y ?? 0)).toBe(true);
  });
});

describe("useMeteogramLayout reactivity", () => {
  it("recomputes when width changes (the prototype read it once)", async () => {
    const width = ref(600);
    const { layout } = useMeteogramLayout(points, () => ({ width: width.value }));
    expect(layout.value?.width).toBe(600);
    const before = layout.value!.plotRight;
    width.value = 1200;
    await nextTick();
    expect(layout.value?.width).toBe(1200);
    expect(layout.value!.plotRight).toBeGreaterThan(before);
  });

  it("maps pointer x back to the nearest point", () => {
    const { layout, indexAtX } = useMeteogramLayout(points, { width: 1000 });
    const l = layout.value!;
    expect(indexAtX(l.xAt(points[10]!.t))).toBe(10);
    expect(indexAtX(-500)).toBe(0);
    expect(indexAtX(99999)).toBe(points.length - 1);
  });
});
