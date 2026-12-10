/**
 * How the wind is drawn, as the user set it in the toolbar's wind dropup.
 *
 * The defaults are the values tuned by eye against both models before any of
 * this was adjustable, so nothing changes for someone who never opens the
 * dropup. The settings are remembered, as the pressure overlay's switches are
 * (`pressureSettings.ts`): they go to `localStorage` and come back on the next
 * visit. Storage is a convenience
 * and nothing more — private windows, blocked site data and a value written by
 * an older version all fall back to the defaults, field by field, rather than
 * reaching the particle layer as something it cannot draw.
 *
 * What is remembered is the visitor's own: a link that asks for wind turns it
 * on for the visit only (`WindVisit`, #55).
 */

import { browserStorage, loadRemembered, saveRemembered } from "./storage";

/** A multiplier on the automatic particle budget (`map/particles.ts`), not a count. */
export type Density = 0.5 | 1 | 2;

export const DENSITIES: readonly { value: Density; label: string }[] = [
  { value: 0.5, label: "Sparse" },
  { value: 1, label: "Normal" },
  { value: 2, label: "Dense" },
];

export interface WindSettings {
  on: boolean;
  /** WeatherLayers' `speedFactor`, applied relative to the zoom. */
  speed: number;
  /** Trail width, in pixels. */
  width: number;
  /** WeatherLayers' `maxAge`: a particle's life in frames, which is its trail's length. */
  life: number;
  density: Density;
}

export interface Range {
  min: number;
  max: number;
  step: number;
}

export const RANGES = {
  speed: { min: 5, max: 60, step: 1 },
  width: { min: 0.5, max: 3, step: 0.1 },
  life: { min: 10, max: 60, step: 1 },
} as const satisfies Record<string, Range>;

export const DEFAULT_WIND: Readonly<WindSettings> = Object.freeze({
  on: true,
  speed: 25,
  width: 1.4,
  life: 25,
  density: 1,
});

export const STORAGE_KEY = "georiva-forecast-viewer:wind";

function inRange(value: unknown, range: Range, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

/**
 * Settings from whatever was stored: each field that is missing, the wrong
 * type or not finite takes its default, and a number out of range is clamped
 * into it.
 */
export function sanitize(raw: unknown): WindSettings {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    on: typeof value.on === "boolean" ? value.on : DEFAULT_WIND.on,
    speed: inRange(value.speed, RANGES.speed, DEFAULT_WIND.speed),
    width: inRange(value.width, RANGES.width, DEFAULT_WIND.width),
    life: inRange(value.life, RANGES.life, DEFAULT_WIND.life),
    density: DENSITIES.some((d) => d.value === value.density) ? (value.density as Density) : DEFAULT_WIND.density,
  };
}

export function loadWindSettings(storage: Storage | null = browserStorage()): WindSettings {
  return loadRemembered(STORAGE_KEY, sanitize, storage);
}

export function saveWindSettings(settings: WindSettings, storage: Storage | null = browserStorage()): void {
  saveRemembered(STORAGE_KEY, settings, storage);
}

/**
 * The wind of one visit: the settings on screen, and the `on` the visitor chose
 * themselves. A link may ask for wind (`deepLink.ts`); that turns it on for the
 * visit, never in what is remembered (#55).
 */
export interface WindVisit {
  shown: WindSettings;
  ownOn: boolean;
}

/** The visit's wind, from what was remembered and whether its link asks for wind. */
export function visitWind(saved: WindSettings, linkAsks: boolean): WindVisit {
  return { shown: linkAsks ? { ...saved, on: true } : { ...saved }, ownOn: saved.on };
}

/** `visit` after the visitor's own change; an `on` among `changes` is theirs. */
export function changeWind(visit: WindVisit, changes: Partial<WindSettings>): WindVisit {
  return { shown: { ...visit.shown, ...changes }, ownOn: changes.on ?? visit.ownOn };
}

/** What to remember of `visit`: the settings on screen, with the visitor's own `on`. */
export function rememberedWind(visit: WindVisit): WindSettings {
  return { ...visit.shown, on: visit.ownOn };
}
