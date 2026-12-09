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

  it("produces labelled axis ticks", () => {
    expect(layout.tempAxisTicks.every((t) => t.value % 4 === 0)).toBe(true);
    expect(layout.tempAxisTicks[0]?.label).toMatch(/°$/);
    expect(layout.precipAxisTicks.length).toBeGreaterThan(1);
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
