export interface XY {
  x: number;
  y: number;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** Straight polyline, `M x y L x y ...`. */
export function linePath(points: readonly XY[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${f(p.x)} ${f(p.y)}`).join(" ");
}
