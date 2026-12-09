import { describe, expect, it } from "vitest";
import { linePath, monotonePath, type XY } from "./path";

/** The path's segments: its start, then each cubic as [c1, c2, end]. */
function parse(d: string): { start: XY; curves: [XY, XY, XY][] } {
  const numbers = (s: string) =>
    s
      .trim()
      .split(/[\s,]+/)
      .map(Number);
  const [mx, my] = numbers(/^M([^LC]+)/.exec(d)![1]!);
  const curves = [...d.matchAll(/C([^C]+)/g)].map((m) => {
    const [a, b, c, e, g, h] = numbers(m[1]!);
    return [
      { x: a!, y: b! },
      { x: c!, y: e! },
      { x: g!, y: h! },
    ] as [XY, XY, XY];
  });
  return { start: { x: mx!, y: my! }, curves };
}

/** Points along one cubic Bézier. */
function sample(p0: XY, [c1, c2, p1]: [XY, XY, XY], steps = 50): XY[] {
  const out: XY[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const at = (a: number, b: number, c: number, d: number) =>
      u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
    out.push({ x: at(p0.x, c1.x, c2.x, p1.x), y: at(p0.y, c1.y, c2.y, p1.y) });
  }
  return out;
}

// A 6-hourly diurnal cycle, as AIFS gives it: the shape that drew a sawtooth.
const diurnal: XY[] = [20, 26.8, 22, 19.5, 21, 27.4, 22.5, 20, 20.5].map((y, i) => ({ x: i * 30, y }));

describe("linePath", () => {
  it("starts with M and joins with L", () => {
    expect(
      linePath([
        { x: 0, y: 0 },
        { x: 10, y: 5 },
        { x: 20, y: 0 },
      ]),
    ).toBe("M0 0 L10 5 L20 0");
  });
});

describe("monotonePath", () => {
  it("draws nothing, a point, or a straight line for fewer than three points", () => {
    expect(monotonePath([])).toBe("");
    expect(monotonePath([{ x: 1, y: 2 }])).toBe("M1 2");
    expect(
      monotonePath([
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ]),
    ).toBe("M0 0 L10 5");
  });

  it("curves through every point, in order", () => {
    const { start, curves } = parse(monotonePath(diurnal));
    expect(start).toEqual(diurnal[0]);
    expect(curves).toHaveLength(diurnal.length - 1);
    curves.forEach(([, , end], i) => {
      expect(end.x).toBeCloseTo(diurnal[i + 1]!.x, 2);
      expect(end.y).toBeCloseTo(diurnal[i + 1]!.y, 2);
    });
  });

  it("never goes beyond the two points it joins, so no peak or trough is invented", () => {
    const { start, curves } = parse(monotonePath(diurnal));
    let from = start;
    for (const curve of curves) {
      const to = curve[2];
      const [low, high] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
      for (const p of sample(from, curve)) {
        expect(p.y).toBeGreaterThanOrEqual(low - 0.01);
        expect(p.y).toBeLessThanOrEqual(high + 0.01);
      }
      from = to;
    }
  });

  it("is flat at a peak, which tops out at the forecast's own value", () => {
    const { curves } = parse(monotonePath(diurnal));
    // diurnal[1] is a peak: the curve arriving at it and the one leaving it are level there.
    expect(curves[0]![1].y).toBeCloseTo(26.8, 2);
    expect(curves[1]![0].y).toBeCloseTo(26.8, 2);
  });

  it("keeps rising data rising, and never runs backwards in time", () => {
    const rising = [0, 1, 1.2, 5, 5.1, 9].map((y, i) => ({ x: i * 10, y }));
    const { start, curves } = parse(monotonePath(rising));
    let from = start;
    for (const curve of curves) {
      let previous = from;
      for (const p of sample(from, curve)) {
        expect(p.y).toBeGreaterThanOrEqual(previous.y - 0.01);
        expect(p.x).toBeGreaterThanOrEqual(previous.x - 0.01);
        previous = p;
      }
      from = curve[2];
    }
  });

  it("handles uneven spacing, hourly then 6-hourly", () => {
    const mixed = [
      { x: 0, y: 20 },
      { x: 10, y: 21 },
      { x: 20, y: 23 },
      { x: 80, y: 27 },
      { x: 140, y: 19 },
    ];
    const { curves } = parse(monotonePath(mixed));
    expect(curves).toHaveLength(4);
    for (const [c1, c2] of curves) expect(Number.isFinite(c1.y) && Number.isFinite(c2.y)).toBe(true);
  });
});
