import { describe, expect, it } from "vitest";
import type { AreaSet, Quantity, RunShapes } from "../api/types";
import { memoryStorage } from "../test-support/memoryStorage";
import {
  DEFAULT_AREAS,
  STORAGE_KEY,
  chosenSet,
  levelsOf,
  loadAreasSettings,
  mayStillCome,
  offersAreas,
  periodText,
  sanitizeAreas,
  saveAreasSettings,
  shapesAt,
  switchLevel,
} from "./areas";

const day = (n: number, areas: Partial<RunShapes["areas"]> = {}): RunShapes => ({
  time: `2026-12-2${n + 1}T00:00:00Z`,
  window: [`2026-12-2${n}T00:00:00Z`, `2026-12-2${n + 1}T00:00:00Z`],
  url: `/day-${n}/`,
  areas: {
    direction: "above",
    units: "mm",
    levels: [
      { level: 10, polygons: 12, empty: false, color: "#fde68a", name: "" },
      { level: 25, polygons: 1, empty: false, color: "#fbbf24", name: "" },
      { level: 50, polygons: 0, empty: true, color: "#123456", name: "Heavy rain" },
    ],
    ...areas,
  },
});
const RUN = [day(0), day(1)];
const set = (collection: string): AreaSet => ({ name: collection, catalog: "models", collection, variable: "areas" });

describe("which document a step is drawn from", () => {
  it("is its window's, after the start and up to the end", () => {
    expect(shapesAt(RUN, "2026-12-20T00:00:00Z")).toBeNull();
    expect(shapesAt(RUN, "2026-12-20T06:00:00+00:00")?.url).toBe("/day-0/");
    expect(shapesAt(RUN, "2026-12-21T00:00:00Z")?.url).toBe("/day-0/");
    expect(shapesAt(RUN, "2026-12-21T03:00:00Z")?.url).toBe("/day-1/");
    expect(shapesAt(RUN, "2026-12-22T06:00:00Z")).toBeNull();
    expect(shapesAt(RUN, null)).toBeNull();
  });

  it("is its own time's alone where it has no window", () => {
    const instant = [{ ...day(0), window: null }];
    expect(shapesAt(instant, "2026-12-21T00:00:00Z")?.url).toBe("/day-0/");
    expect(shapesAt(instant, "2026-12-20T12:00:00Z")).toBeNull();
  });

  it("may still come past the last one made, never before the first", () => {
    expect(mayStillCome([], "2026-12-20T06:00:00Z")).toBe(true);
    expect(mayStillCome(RUN, "2026-12-22T06:00:00Z")).toBe(true);
    expect(mayStillCome(RUN, "2026-12-20T00:00:00Z")).toBe(false);
    expect(mayStillCome(RUN, "2026-12-21T06:00:00Z")).toBe(false);
  });
});

describe("the levels listed", () => {
  it("say what each is, its shade, whether it is on and what it holds", () => {
    expect(levelsOf(RUN, RUN[0], [25])).toEqual([
      { level: 10, sign: "≥", unit: "mm", label: "≥ 10 mm", shade: "#fde68a", on: true, count: "12 areas" },
      { level: 25, sign: "≥", unit: "mm", label: "≥ 25 mm", shade: "#fbbf24", on: false, count: "1 area" },
      { level: 50, sign: "≥", unit: "mm", label: "Heavy rain (≥ 50 mm)", shade: "#123456", on: true, count: "none" },
    ]);
  });

  it("stay listed at a step with no areas, with nothing counted", () => {
    expect(levelsOf(RUN, null).map((l) => [l.label, l.count])).toEqual([["≥ 10 mm", ""], ["≥ 25 mm", ""], ["Heavy rain (≥ 50 mm)", ""]]);
    expect(levelsOf([], null)).toEqual([]);
  });

  it("read the other way for areas below", () => {
    const [low] = levelsOf([], day(0, { direction: "below", units: "°C" }));
    expect(low.label).toBe("≤ 10 °C");
    expect(levelsOf([], day(0, { units: "1" }))[0].label).toBe("≥ 10");
  });

  it("are switched one at a time", () => {
    expect(switchLevel(undefined, 10, false)).toEqual([10]);
    expect(switchLevel([10], 25, false)).toEqual([10, 25]);
    expect(switchLevel([10, 25], 10, true)).toEqual([25]);
  });
});

describe("the sets offered", () => {
  it("open on the one chosen before, while it is still there", () => {
    const sets = [set("rain"), set("wet")];
    expect(chosenSet(sets, "models/wet/areas")).toBe(sets[1]);
    expect(chosenSet(sets, "models/gone/areas")).toBe(sets[0]);
    expect(chosenSet([], undefined)).toBeNull();
  });

  it("bring the control up wherever any model has one", () => {
    const quantity = (...areas: (AreaSet[] | undefined)[]) =>
      ({ sources: areas.map((a) => ({ areas: a })) }) as unknown as Quantity;
    expect(offersAreas(quantity(undefined, [set("rain")]))).toBe(true);
    expect(offersAreas(quantity(undefined, []))).toBe(false);
    expect(offersAreas(undefined)).toBe(false);
  });
});

it("writes a window on the clock valid times are shown on", () => {
  expect(periodText(RUN[0], "UTC")).toBe("20 Dec 00:00 – 21 Dec 00:00");
  expect(periodText(RUN[0], "Africa/Nairobi")).toBe("20 Dec 03:00 – 21 Dec 03:00");
  expect(periodText({ ...RUN[0], window: null }, "UTC")).toBe("");
});

describe("what is remembered", () => {
  it("starts off, and comes back as it was saved", () => {
    expect(loadAreasSettings(memoryStorage())).toEqual({ on: false, chosen: {}, off: {}, fill: 0.6 });
    const storage = memoryStorage();
    const settings = { on: true, chosen: { "ifs/rain": "models/wet/areas" }, off: { "models/wet/areas": [10] }, fill: 0.2 };
    saveAreasSettings(settings, storage);
    expect(loadAreasSettings(storage)).toEqual(settings);
  });

  it("drops what it cannot read and keeps the rest", () => {
    expect(sanitizeAreas({ on: "yes", chosen: { a: 1, b: "x" }, off: { a: [10, "25"], b: 3 } })).toEqual({
      on: false,
      chosen: { b: "x" },
      off: { a: [10] },
      fill: 0.6,
    });
    expect(sanitizeAreas([])).toEqual(DEFAULT_AREAS);
    expect(loadAreasSettings(memoryStorage({ [STORAGE_KEY]: "{" }))).toEqual(DEFAULT_AREAS);
  });

  it("never shares the defaults' own maps between readings", () => {
    sanitizeAreas(null).chosen.a = "x";
    expect(sanitizeAreas(null).chosen).toEqual({});
  });
});

describe("the fill", () => {
  it("is what was remembered, or the default for anything out of range", () => {
    expect(sanitizeAreas({ fill: 0 }).fill).toBe(0);
    expect(sanitizeAreas({ on: true }).fill).toBe(DEFAULT_AREAS.fill);
    expect(sanitizeAreas({ fill: 3 }).fill).toBe(DEFAULT_AREAS.fill);
  });
});
