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

export interface FitRowsOptions {
  /** How many rows the axis has: its height is `rows` steps. */
  rows: number;
  /** The steps to try, finest first. Past the last, 1-2-5 steps continue. */
  steps: readonly number[];
  /** Rows kept clear above the data, for what is drawn over it (the weather icons). */
  headroomRows?: number;
  /** The axis starts at zero (precipitation, wind), rather than where the data does. */
  zeroBased?: boolean;
}

/** The next 1-2-5 step after `step`. */
function nextNiceStep(step: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(step) + 1e-9));
  const frac = step / pow;
  return (frac < 2 - 1e-9 ? 2 : frac < 5 - 1e-9 ? 5 : 10) * pow;
}

/**
 * An axis of `rows` equal rows, every row line a whole multiple of the step:
 * the finest step whose rows hold [min, max] below the headroom. Fixed rows
 * keep the chart one height whatever the place, and whole steps make every
 * gridline a round value. A range smaller than its rows sits centred in them,
 * unless the axis is zero-based.
 */
export function fitRows(
  min: number,
  max: number,
  { rows, steps, headroomRows = 0, zeroBased = false }: FitRowsOptions,
): { lo: number; step: number; hi: number } {
  const dataRows = Math.max(1, rows - headroomRows);
  const tidy = (v: number) => Math.round(v * 1e9) / 1e9 + 0; // + 0 turns -0 into 0
  let step = steps[0] ?? 1;
  for (let i = 0; i < 200; i++) {
    let lo = zeroBased ? 0 : Math.floor(min / step + 1e-9) * step;
    const used = Math.ceil((max - lo) / step - 1e-9);
    if (used <= dataRows) {
      if (!zeroBased) lo -= Math.floor((dataRows - Math.max(used, 1)) / 2) * step;
      return { lo: tidy(lo), step, hi: tidy(lo + rows * step) };
    }
    step = i + 1 < steps.length ? steps[i + 1]! : nextNiceStep(step);
  }
  return { lo: min, step: (max - min) / dataRows, hi: min + ((max - min) / dataRows) * rows };
}
