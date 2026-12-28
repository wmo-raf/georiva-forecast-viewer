/**
 * Areas above or below thresholds, drawn over the quantity they were made from.
 *
 * A source lists its area sets on that quantity's binding alone, so they come
 * and go with the layer. A run's areas are one document per forecast window
 * (a day, say), each holding every level; which window a step is in, and what
 * is written beside each level, are decided here. Pure functions: the store
 * sequences the loads and `MapView.vue` draws.
 */

import type { AreaSet, Quantity, RunShapes } from "../api/types";
import { wallClock } from "./clock";
import { MONTHS } from "./runs";
import { browserStorage, loadRemembered, saveRemembered } from "./storage";

export interface AreasSettings {
  on: boolean;
  /** The set last chosen for each model and quantity that offers several, by `setKey`. */
  chosen: Record<string, string>;
  /** The levels switched off in each set: every other is on, one added later included. */
  off: Record<string, number[]>;
  /** How opaque the fill is, 0 to 1; at 0 the outlines stand alone. */
  fill: number;
}

export const DEFAULT_AREAS: Readonly<AreasSettings> = Object.freeze({ on: false, chosen: {}, off: {}, fill: 0.6 });

export const STORAGE_KEY = "georiva-forecast-viewer:areas";

const entries = (raw: unknown) => (raw && typeof raw === "object" && !Array.isArray(raw) ? Object.entries(raw) : []);

/** Settings from whatever was stored: anything unreadable is dropped, and the rest kept. */
export function sanitizeAreas(raw: unknown): AreasSettings {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    on: typeof value.on === "boolean" ? value.on : DEFAULT_AREAS.on,
    chosen: Object.fromEntries(entries(value.chosen).filter(([, key]) => typeof key === "string")),
    off: Object.fromEntries(
      entries(value.off)
        .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
        .map(([key, levels]) => [key, levels.filter((level): level is number => typeof level === "number")]),
    ),
    fill: typeof value.fill === "number" && value.fill >= 0 && value.fill <= 1 ? value.fill : DEFAULT_AREAS.fill,
  };
}

export const loadAreasSettings = (storage: Storage | null = browserStorage()): AreasSettings =>
  loadRemembered(STORAGE_KEY, sanitizeAreas, storage);

export const saveAreasSettings = (settings: AreasSettings, storage: Storage | null = browserStorage()): void =>
  saveRemembered(STORAGE_KEY, settings, storage);

/** One set's name in what is remembered: its address, as its shown name is the operator's to change. */
export const setKey = (set: AreaSet) => `${set.catalog}/${set.collection}/${set.variable}`;

/** Whether any model has areas over `quantity`: the control stands wherever one does. */
export const offersAreas = (quantity: Quantity | undefined) => !!quantity?.sources.some((s) => s.areas?.length);

/** The set chosen before, while the model still offers it, else its first. */
export function chosenSet(sets: AreaSet[], remembered: string | undefined): AreaSet | null {
  return sets.find((set) => setKey(set) === remembered) ?? sets[0] ?? null;
}

/**
 * The document covering `time`: a window is what fell from its start to its
 * end, so it holds at every step after the one and up to the other. Shapes of
 * no window are of their own time alone.
 */
export function shapesAt(shapes: RunShapes[], time: string | null): RunShapes | null {
  if (!time) return null;
  const at = Date.parse(time);
  return (
    shapes.find(({ window, time: valid }) =>
      window ? Date.parse(window[0]) < at && at <= Date.parse(window[1]) : Date.parse(valid) === at,
    ) ?? null
  );
}

/** Whether the document `time` needs may still be on its way: each day of a run is made in its turn. */
export function mayStillCome(shapes: RunShapes[], time: string | null): boolean {
  if (!time || shapesAt(shapes, time)) return false;
  return shapes.every((s) => Date.parse(s.time) < Date.parse(time));
}

export interface AreaLevel {
  level: number;
  /** `≥` or `≤`, and the unit, blank for a plain number: for a key that writes them once. */
  sign: string;
  unit: string;
  /** `≥ 10 mm`, or `Heavy rain (≥ 50 mm)` for one its product names. */
  label: string;
  /** The colour chosen on its product, as core's own maps draw it. */
  shade: string;
  on: boolean;
  /** `12 areas`, or `none`; blank while the step's own document is not known. */
  count: string;
}

/** A unit as core's legends write it: none for a plain number (`shapes.js`). */
function shownUnit(units = ""): string {
  const symbol = units.trim();
  return ["1", "-", "dimensionless", "none", "unitless"].includes(symbol.toLowerCase()) ? "" : symbol;
}

/**
 * The levels to list: the step's own, or while it has none (the run's first
 * step), those of the run's other documents, so the switches do not come and go.
 */
export function levelsOf(shapes: RunShapes[], current: RunShapes | null, off: number[] = []): AreaLevel[] {
  const described = (current ?? shapes.find((s) => s.areas))?.areas;
  if (!described) return [];
  const sign = described.direction === "below" ? "≤" : "≥";
  const unit = shownUnit(described.units);
  const label = (level: number, name: string) => {
    const value = `${sign} ${level} ${unit}`.trim();
    return name ? `${name} (${value})` : value;
  };
  return described.levels.map((entry) => ({
    level: entry.level,
    sign,
    unit,
    label: label(entry.level, entry.name),
    shade: entry.color,
    on: !off.includes(entry.level),
    count: !current ? "" : entry.empty ? "none" : `${entry.polygons} ${entry.polygons === 1 ? "area" : "areas"}`,
  }));
}

/** The levels off once `level` is switched. */
export function switchLevel(off: number[] = [], level: number, on: boolean): number[] {
  const others = off.filter((other) => other !== level);
  return on ? others : [...others, level];
}

/** What a window covers, on the clock valid times are shown on: `27 Dec 21:00 – 28 Dec 21:00`. */
export function periodText(shapes: RunShapes | null, zone: string): string {
  if (!shapes?.window) return "";
  return shapes.window
    .map((instant) => {
      const { day, month, hours, minutes } = wallClock(instant, zone);
      return `${day} ${MONTHS[month - 1]} ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    })
    .join(" – ");
}
