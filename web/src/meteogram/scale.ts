export type Scale = (value: number) => number;

/** Map a value from `domain` to `range`. A zero-width domain maps to the range midpoint. */
export function linearScale(domain: readonly [number, number], range: readonly [number, number]): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (span === 0) return () => (r0 + r1) / 2;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** A "nice" tick step (1, 2, 5 x 10^n) giving roughly `targetTicks` ticks over `span`. */
export function niceStride(span: number, targetTicks = 4): number {
  if (!Number.isFinite(span) || span <= 0) return 1;
  const raw = span / Math.max(1, targetTicks);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const frac = raw / pow;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return nice * pow;
}

export interface AxisTickOptions {
  /** Fixed step between ticks. When omitted, a nice step is chosen. */
  stride?: number;
  targetTicks?: number;
}

/** The step used for ticks: the fixed stride when given, otherwise a nice one. */
export function resolveStride(min: number, max: number, opts: AxisTickOptions = {}): number {
  return opts.stride && opts.stride > 0 ? opts.stride : niceStride(max - min, opts.targetTicks);
}

/** Format a tick value, keeping decimals only when the stride is fractional (0.5 -> "0.5"). */
export function formatTickValue(value: number, stride: number): string {
  const decimals = stride >= 1 ? 0 : Math.min(2, Math.ceil(-Math.log10(stride) - 1e-9));
  return value.toFixed(decimals);
}

/**
 * Ticks that are multiples of the stride and fall inside [min, max].
 * Always returns at least one tick when the range is non-empty.
 */
export function buildAxisTicks(min: number, max: number, opts: AxisTickOptions = {}): number[] {
  if (!(max >= min)) return [];
  const stride = resolveStride(min, max, opts);
  const first = Math.ceil(min / stride - 1e-9) * stride;
  const ticks: number[] = [];
  // guard against runaway loops with absurd inputs
  for (let v = first, i = 0; v <= max + 1e-9 && i < 1000; v += stride, i++) {
    ticks.push(Math.round(v / stride) * stride + 0); // + 0 turns -0 into 0
  }
  return ticks;
}
