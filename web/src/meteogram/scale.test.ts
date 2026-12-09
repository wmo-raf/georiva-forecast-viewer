import { describe, expect, it } from "vitest";
import { buildAxisTicks, fitRows, formatTickValue, linearScale, niceStride, resolveStride } from "./scale";

describe("linearScale", () => {
  it("maps and inverts ranges", () => {
    const y = linearScale([0, 10], [100, 0]);
    expect(y(0)).toBe(100);
    expect(y(10)).toBe(0);
    expect(y(2.5)).toBe(75);
  });

  it("does not divide by zero on an empty domain", () => {
    expect(linearScale([5, 5], [0, 10])(5)).toBe(5);
  });
});

describe("niceStride", () => {
  it("picks 1, 2, 5 times a power of ten", () => {
    expect(niceStride(10, 5)).toBe(2);
    expect(niceStride(1, 3)).toBe(0.5);
    expect(niceStride(100, 4)).toBe(50);
  });

  it("falls back to 1 for invalid spans", () => {
    expect(niceStride(0)).toBe(1);
    expect(niceStride(NaN)).toBe(1);
  });
});

describe("buildAxisTicks", () => {
  it("uses a fixed stride and lands on multiples", () => {
    expect(buildAxisTicks(-1.2, 21, { stride: 4 })).toEqual([0, 4, 8, 12, 16, 20]);
  });

  it("includes ticks at the bounds", () => {
    expect(buildAxisTicks(0, 3, { stride: 1 })).toEqual([0, 1, 2, 3]);
  });

  it("returns [] for an inverted range", () => {
    expect(buildAxisTicks(5, 1)).toEqual([]);
  });

  it("has no float noise for fractional strides", () => {
    expect(buildAxisTicks(0, 1, { stride: 0.1 }).map((v) => v.toFixed(1))).toHaveLength(11);
  });
});

describe("formatTickValue", () => {
  it("shows decimals only for fractional strides", () => {
    const stride = resolveStride(0, 1, { targetTicks: 3 });
    expect(stride).toBe(0.5);
    expect(buildAxisTicks(0, 1, { stride }).map((v) => formatTickValue(v, stride))).toEqual(["0.0", "0.5", "1.0"]);
    expect(formatTickValue(4, 2)).toBe("4");
  });
});

describe("fitRows", () => {
  const TEMP = [1, 2, 4, 5, 10];

  it("picks the finest step whose rows hold the range, leaving the headroom rows above it", () => {
    // Nairobi: 18.5 to 27.4 over 7 rows with 2 kept for the icons: 2° rows, 18° to 32°.
    const axis = fitRows(18.5, 27.4, { rows: 7, steps: TEMP, headroomRows: 2 });
    expect(axis).toEqual({ lo: 18, step: 2, hi: 32 });
  });

  it("starts on a whole step, so every row line is a round value", () => {
    const axis = fitRows(-3.2, 4.1, { rows: 7, steps: TEMP, headroomRows: 2 });
    expect(Math.abs(axis.lo % axis.step)).toBe(0); // -4 % 2 is -0
    expect(axis.hi).toBe(axis.lo + 7 * axis.step);
    expect(axis.lo).toBeLessThanOrEqual(-3.2);
    expect(axis.lo + 5 * axis.step).toBeGreaterThanOrEqual(4.1);
  });

  it("centres a small range in the spare rows rather than sitting it on the floor", () => {
    // 24 to 25 needs one 1° row; four are spare, two go below.
    expect(fitRows(24, 25, { rows: 7, steps: TEMP, headroomRows: 2 })).toEqual({ lo: 22, step: 1, hi: 29 });
  });

  it("starts at zero when asked, and grows the step with the peak", () => {
    expect(fitRows(0, 5.2, { rows: 3, steps: [1, 2, 5, 10], zeroBased: true })).toEqual({ lo: 0, step: 2, hi: 6 });
    expect(fitRows(0, 0, { rows: 7, steps: [0.5, 1, 2], zeroBased: true })).toEqual({ lo: 0, step: 0.5, hi: 3.5 });
    expect(fitRows(0, 40, { rows: 3, steps: [1, 2, 5, 10], zeroBased: true }).step).toBe(20);
  });

  it("keeps going past the listed steps for an extreme range", () => {
    const axis = fitRows(-40, 50, { rows: 7, steps: TEMP, headroomRows: 2 });
    expect(axis.lo + 5 * axis.step).toBeGreaterThanOrEqual(50);
    expect(axis.lo).toBeLessThanOrEqual(-40);
  });
});
