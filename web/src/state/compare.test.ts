import { describe, expect, it } from "vitest";
import type { ColourTable, EdrParameter, Encoding, Source } from "../api/types";
import { codeOf, decode } from "../map/colourTable";
import {
  comparedValue,
  difference,
  heldTime,
  layoutShown,
  layoutsFor,
  offeredTimes,
  openingModels,
  outside,
  rangeNote,
  recolour,
  sameUnit,
  sharedRuns,
} from "./compare";

const T0 = Date.UTC(2026, 11, 28, 18);
/** Steps `every` hours apart, from `from` to `to` hours after the 18Z start. */
const steps = (from: number, to: number, every: number) =>
  Array.from({ length: (to - from) / every + 1 }, (_, i) => new Date(T0 + (from + i * every) * 3_600_000).toISOString());
const hours = (times: string[]) => times.map((t) => (Date.parse(t) - T0) / 3_600_000);

describe("the layout", () => {
  it("is columns until there are four, then a grid", () => {
    expect([2, 3, 4].map((n) => layoutShown(null, n))).toEqual(["columns", "columns", "grid"]);
  });
  it("is the user's where it applies: two models have no grid of their own", () => {
    expect(layoutShown("lead", 2)).toBe("lead");
    expect(layoutShown("grid", 2)).toBe("columns");
    expect(layoutShown("grid", 3)).toBe("grid");
    expect(layoutsFor(2)).toEqual(["columns", "lead"]);
  });
});

describe("the models it opens with", () => {
  const sources = ["wrf", "gfs", "ifs"].map((slug) => ({ slug }) as Source);
  it("are the one on screen and the next in the operator's order, round to the first", () => {
    expect(openingModels(sources, "wrf")).toEqual(["wrf", "gfs"]);
    expect(openingModels(sources, "ifs")).toEqual(["ifs", "wrf"]);
  });
  it("are never one model twice", () => {
    expect(openingModels(sources.slice(0, 1), "wrf")).toEqual(["wrf"]);
  });
});

describe("the times offered", () => {
  it("are those every covering model holds", () => {
    expect(hours(offeredTimes([steps(0, 24, 6), steps(0, 24, 1)]))).toEqual([0, 6, 12, 18, 24]);
  });
  it("go on past a model that has ended, and start before one that has not begun", () => {
    // A 6-hourly and an hourly run to 72 h, and a short one from 6 to 53 h.
    expect(hours(offeredTimes([steps(0, 72, 6), steps(0, 72, 1), steps(6, 53, 1)]))).toEqual([
      0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72,
    ]);
  });
  it("stop where one model is left", () => {
    expect(hours(offeredTimes([steps(0, 12, 6), steps(0, 48, 6)]))).toEqual([0, 6, 12]);
  });
  it("are none when the runs do not meet", () => {
    expect(offeredTimes([steps(0, 12, 6), steps(18, 30, 6)])).toEqual([]);
    expect(offeredTimes([steps(0, 12, 6), steps(1, 13, 6)])).toEqual([]);
  });
  it("are the one model's own when it is alone", () => {
    expect(hours(offeredTimes([steps(0, 12, 6), []]))).toEqual([0, 6, 12]);
    expect(offeredTimes([])).toEqual([]);
  });
  it("match one instant however it is spelled", () => {
    const [z] = steps(0, 0, 1);
    const offset = z.replace(".000Z", "+00:00");
    expect(offeredTimes([[z], [offset]])).toEqual([z]);
    expect(heldTime([offset], z)).toBe(offset);
  });
});

it("says which side of a run a time falls", () => {
  const run = steps(6, 12, 6);
  expect([0, 6, 18].map((h) => outside(run, steps(h, h, 1)[0]))).toEqual(["before", null, "after"]);
});

describe("the runs a total is compared over", () => {
  const runs = (...starts: number[]) => starts.map((h) => ({ reference_time: steps(h, h, 1)[0], valid_times: [] }));
  it("are those every model has, newest first", () => {
    expect(hours(sharedRuns([runs(12, 6, 0), runs(18, 6, 0), runs(0, 6)]))).toEqual([6, 0]);
  });
  it("may be none", () => {
    expect(sharedRuns([runs(12), runs(6)])).toEqual([]);
    expect(sharedRuns([])).toEqual([]);
  });
});

const parameter = (range: [number, number], unit = "°C", encoding: Encoding = { curve: "linear", range }): EdrParameter => ({
  label: "",
  unit: { symbol: unit },
  "x-georiva": {
    image_unscale: range,
    encoding,
    // Each code's colour is its own number, so a test reads which was taken.
    colour_table: Array.from({ length: 256 }, (_, i) => [i, 0, 0, 255]) as ColourTable,
  },
});

describe("one colour scale", () => {
  it("leaves a texture stored over the same range as it is", () => {
    const scale = parameter([-40, 40]);
    expect(recolour(scale, [-40, 40], scale["x-georiva"].encoding)).toEqual(scale["x-georiva"].colour_table);
  });
  it("gives one value one colour, whatever range and curve it is stored in", () => {
    const scale = parameter([-40, 40]);
    const encoding: Encoding = { curve: "sqrt", range: [-40, 30] };
    const table = recolour(scale, [-40, 30], encoding)!;
    for (const code of [0, 40, 128, 200, 255]) {
      expect(table[code][0]).toBe(codeOf(decode(code, [-40, 30], encoding), [-40, 40]));
    }
    // 30 °C is not the top of the shared scale.
    expect(table[255][0]).toBe(223);
  });
  it("turns every curve round", () => {
    for (const encoding of [
      { curve: "linear", range: [0.5, 250] },
      { curve: "sqrt", range: [0.5, 250] },
      { curve: "log", range: [0.5, 250] },
    ] as Encoding[]) {
      for (let code = 0; code < 256; code++) expect(codeOf(decode(code, [0.5, 250], encoding), [0.5, 250], encoding)).toBe(code);
    }
  });
  it("tells units apart", () => {
    expect(sameUnit(parameter([0, 1]), parameter([5, 6]))).toBe(true);
    expect(sameUnit(parameter([0, 1]), parameter([0, 1], "K"))).toBe(false);
  });
  it("says where a stored range stops short of the scale", () => {
    const scale = parameter([-40, 40]);
    expect(rangeNote(parameter([-40, 40]), scale)).toBeNull();
    expect(rangeNote(parameter([-60, 60]), scale)).toBeNull();
    expect(rangeNote(parameter([-40, 30]), scale)).toBe("Stored only up to 30 °C");
    expect(rangeNote(parameter([-10, 40]), scale)).toBe("Stored only from -10 °C");
    expect(rangeNote(parameter([-10, 30]), scale)).toBe("Stored only from -10 to 30 °C");
  });
});

it("says a value at the end of its stored range as at least, or at most", () => {
  expect(comparedValue({ value: 24.26 }, 1)).toBe("24.3");
  expect(comparedValue({ above: 30 }, 1)).toBe("≥ 30.0");
  expect(comparedValue({ below: -40 }, 1)).toBe("≤ -40.0");
  expect(comparedValue({ below: 0.25 }, 1)).toBe("≤ 0.25");
  expect(comparedValue(null, 1)).toBeNull();
});

describe("a difference", () => {
  it("is from the reference, signed, between the values as shown", () => {
    expect(difference({ value: 26.04 }, { value: 24.26 }, 1)).toEqual({ text: "+1.7", sign: 1 });
    expect(difference({ value: 24 }, { value: 25.5 }, 1)).toEqual({ text: "−1.5", sign: -1 });
    expect(difference({ value: 24.01 }, { value: 24.04 }, 1)).toEqual({ text: "±0.0", sign: 0 });
  });
  it("is not made from the end of a stored range, or from nothing", () => {
    expect(difference({ above: 30 }, { value: 24 }, 1)).toBeNull();
    expect(difference({ value: 24 }, { below: 0.5 }, 1)).toBeNull();
    expect(difference(null, { value: 24 }, 1)).toBeNull();
  });
});
