import { describe, expect, it } from "vitest";
import { buildAxisTicks, formatTickValue, linearScale, niceStride, resolveStride } from "./scale";
import { linePath } from "./path";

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

describe("paths", () => {
  const pts = [
    { x: 0, y: 0 },
    { x: 10, y: 5 },
    { x: 20, y: 0 },
  ];

  it("linePath starts with M and joins with L", () => {
    expect(linePath(pts)).toBe("M0 0 L10 5 L20 0");
  });
});
