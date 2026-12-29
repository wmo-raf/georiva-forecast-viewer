/**
 * The rules of comparison mode: two to four models drawing one quantity at one
 * moment (`docs/comparison-mode.md`).
 *
 * Models are matched by valid time, never by lead time: a forecaster decides
 * about Tuesday noon, whenever each run started. Times are compared as
 * instants, since two collections may spell one differently.
 *
 * Pure functions, so the rules are tested without a map; `compareStore.ts`
 * sequences the loads and holds the choices.
 */

import type { ColourTable, EdrParameter, Encoding, Source } from "../api/types";
import { codeOf, decode, TOP_CODE } from "../map/colourTable";
import { formatLimit, formatValue } from "../map/places";
import type { Reading } from "../map/sample";
import type { TimelineRun } from "./timeline";

export const MIN_MODELS = 2;
export const MAX_MODELS = 4;

// ---- the arrangement ----

export const LAYOUTS = ["grid", "columns", "lead"] as const;
export type CompareLayout = (typeof LAYOUTS)[number];

export function isLayout(value: unknown): value is CompareLayout {
  return LAYOUTS.includes(value as CompareLayout);
}

/** The arrangements worth offering: two models in a grid are two columns. */
export function layoutsFor(count: number): CompareLayout[] {
  return count > 2 ? [...LAYOUTS] : ["columns", "lead"];
}

/** The arrangement drawn: the user's choice where it applies, else columns, or a grid for four. */
export function layoutShown(choice: CompareLayout | null, count: number): CompareLayout {
  if (choice && layoutsFor(count).includes(choice)) return choice;
  return count >= MAX_MODELS ? "grid" : "columns";
}

// ---- which models ----

/** The models comparison opens with: the one on screen, first, and the next in the operator's order. */
export function openingModels(sources: Source[], current: string): string[] {
  const at = sources.findIndex((s) => s.slug === current);
  if (at === -1) return sources.slice(0, MIN_MODELS).map((s) => s.slug);
  const next = sources[(at + 1) % sources.length];
  return next.slug === current ? [current] : [current, next.slug];
}

// ---- time ----

/**
 * The times offered: those that every model whose run covers them holds, and
 * at least two do. A model that has ended, or not begun, does not take a time
 * from the others; one with coarser steps does, so no map blinks out between
 * them. One model alone — the others failed — offers its own.
 */
export function offeredTimes(runs: string[][]): string[] {
  const models = runs
    .filter((times) => times.length > 0)
    .map((times) => {
      const instants = times.map((t) => Date.parse(t));
      return { held: new Set(instants), first: Math.min(...instants), last: Math.max(...instants) };
    });
  const needed = Math.min(MIN_MODELS, models.length);
  const spelled = new Map<number, string>();
  for (const times of runs) {
    for (const time of times) {
      const instant = Date.parse(time);
      if (!spelled.has(instant)) spelled.set(instant, time);
    }
  }
  return [...spelled.keys()]
    .sort((a, b) => a - b)
    .filter((instant) => {
      const covering = models.filter((m) => instant >= m.first && instant <= m.last);
      return covering.length >= needed && covering.every((m) => m.held.has(instant));
    })
    .map((instant) => spelled.get(instant)!);
}

/** `time` as this run spells it, or null when the run does not hold it. */
export function heldTime(times: string[], time: string): string | null {
  const instant = Date.parse(time);
  return times.find((t) => Date.parse(t) === instant) ?? null;
}

/** Whether `time` is before the run's first step, after its last, or neither. */
export function outside(times: string[], time: string): "before" | "after" | null {
  if (times.length === 0) return null;
  const instant = Date.parse(time);
  if (instant < Date.parse(times[0])) return "before";
  return instant > Date.parse(times[times.length - 1]) ? "after" : null;
}

/**
 * The start times every model has a run from, newest first, as the first model
 * spells them: what a total since the run started can be compared over.
 */
export function sharedRuns(models: TimelineRun[][]): string[] {
  const [first, ...rest] = models;
  if (!first) return [];
  const others = rest.map((runs) => new Set(runs.map((r) => Date.parse(r.reference_time))));
  return first
    .map((r) => r.reference_time)
    .filter((reference) => others.every((starts) => starts.has(Date.parse(reference))))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
}

// ---- one colour scale ----

const unitOf = (parameter: EdrParameter) => parameter.unit?.symbol ?? "";

/** Whether two parameters are in one unit, so that one number means one thing on both maps. */
export function sameUnit(a: EdrParameter, b: EdrParameter): boolean {
  return unitOf(a) === unitOf(b);
}

/**
 * `scale`'s colours for another texture's codes: each code's value, coloured as
 * `scale` colours that value. Codes of two variables stored over two ranges
 * stand for different values, so one table cannot be laid over both.
 */
export function recolour(
  scale: EdrParameter,
  unscale: readonly [number, number],
  encoding: Encoding | null | undefined,
): ColourTable | undefined {
  const { colour_table: table, image_unscale: range, encoding: curve } = scale["x-georiva"];
  if (!table || table.length <= TOP_CODE) return table;
  return Array.from({ length: TOP_CODE + 1 }, (_, code) => table[codeOf(decode(code, unscale, encoding), range, curve)]);
}

/**
 * What a map says when its model's stored range stops short of the shared
 * scale, or null. Values beyond a stored range were never kept, so the map is
 * flat there whatever it is painted with, and that must not read as the models
 * disagreeing.
 */
export function rangeNote(parameter: EdrParameter, scale: EdrParameter): string | null {
  const [low, high] = parameter["x-georiva"].image_unscale;
  const ticks = scale["x-georiva"].legend?.ticks ?? [];
  const ends = ticks.length > 1 ? [ticks[0][1], ticks[ticks.length - 1][1]] : scale["x-georiva"].image_unscale;
  // The noise of a unit conversion is not a shorter range.
  const slack = Math.abs(ends[1] - ends[0]) * 1e-3;
  const unit = unitOf(parameter);
  const say = (value: number) => (unit ? `${formatLimit(value)} ${unit}` : formatLimit(value));
  const from = low > ends[0] + slack;
  const to = high < ends[1] - slack;
  if (from && to) return `Stored only from ${formatLimit(low)} to ${say(high)}`;
  if (to) return `Stored only up to ${say(high)}`;
  return from ? `Stored only from ${say(low)}` : null;
}

// ---- values at a point ----

/** Decimals for a compared value: one more than whole numbers, or a difference of 0.4 would read as none. */
export function comparedDecimals(decimals: number): number {
  return Math.max(1, decimals);
}

/**
 * A compared value as text. At the end of a stored range the forecast is known
 * only to be at least, or at most, that end: `≥ 30.0`.
 */
export function comparedValue(reading: Reading | null, decimals: number): string | null {
  if (!reading) return null;
  if ("value" in reading) return Number.isFinite(reading.value) ? formatValue(reading.value, decimals) : null;
  const limit = "above" in reading ? reading.above : reading.below;
  const exact = formatLimit(limit);
  const rounded = formatValue(limit, decimals);
  // A limit finer than the decimals (0.25) is said as it is, never rounded past itself.
  return `${"above" in reading ? "≥" : "≤"} ${Number(rounded) === Number(exact) ? rounded : exact}`;
}

export interface Difference {
  text: string;
  sign: -1 | 0 | 1;
}

/**
 * How far `reading` is from the reference's, or null where either is not a
 * number: no data, or a value at the end of its stored range. Taken between the
 * rounded values, so it agrees with the two on screen.
 */
export function difference(reading: Reading | null, reference: Reading | null, decimals: number): Difference | null {
  if (!reading || !reference || !("value" in reading) || !("value" in reference)) return null;
  const rounded = (value: number) => Number(formatValue(value, decimals));
  const by = Number((rounded(reading.value) - rounded(reference.value)).toFixed(decimals));
  if (!Number.isFinite(by)) return null;
  if (by === 0) return { text: `±${(0).toFixed(decimals)}`, sign: 0 };
  return { text: `${by > 0 ? "+" : "−"}${Math.abs(by).toFixed(decimals)}`, sign: by > 0 ? 1 : -1 };
}
