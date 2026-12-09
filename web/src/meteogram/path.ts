export interface XY {
  x: number;
  y: number;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** Straight polyline, `M x y L x y ...`. */
export function linePath(points: readonly XY[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${f(p.x)} ${f(p.y)}`).join(" ");
}

/**
 * The slope at `p1`, between its neighbours: zero at a peak or a trough (the
 * neighbours' slopes differ in sign), and never steep enough to carry the
 * curve past either neighbour. Fritsch–Carlson, as d3's `curveMonotoneX`.
 */
function innerSlope(p0: XY, p1: XY, p2: XY): number {
  const h0 = p1.x - p0.x;
  const h1 = p2.x - p1.x;
  if (h0 <= 0 || h1 <= 0) return 0;
  const s0 = (p1.y - p0.y) / h0;
  const s1 = (p2.y - p1.y) / h1;
  const p = (s0 * h1 + s1 * h0) / (h0 + h1);
  return (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
}

/** The slope at an end, from the segment beside it and the slope at its other end. */
function endSlope(a: XY, b: XY, slopeAtOther: number): number {
  const h = b.x - a.x;
  return h ? (3 * (b.y - a.y)) / h / 2 - slopeAtOther / 2 : slopeAtOther;
}

/**
 * A smooth curve through every point that never goes beyond the two points
 * it joins: no peak above the forecast's highest value, no dip below its
 * lowest, no wind speed under zero. A spline such as Catmull-Rom overshoots
 * at each turn, which on a 6-hourly series would invent an afternoon a degree
 * warmer than forecast. Points must be in increasing x, as time is.
 */
export function monotonePath(points: readonly XY[]): string {
  const n = points.length;
  if (n < 3) return linePath(points);
  const slopes = new Array<number>(n);
  for (let i = 1; i < n - 1; i++) slopes[i] = innerSlope(points[i - 1]!, points[i]!, points[i + 1]!);
  slopes[0] = endSlope(points[0]!, points[1]!, slopes[1]!);
  slopes[n - 1] = endSlope(points[n - 1]!, points[n - 2]!, slopes[n - 2]!);

  let d = `M${f(points[0]!.x)} ${f(points[0]!.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const third = (b.x - a.x) / 3;
    d += ` C${f(a.x + third)} ${f(a.y + third * slopes[i]!)} ${f(b.x - third)} ${f(b.y - third * slopes[i + 1]!)} ${f(b.x)} ${f(b.y)}`;
  }
  return d;
}
