/**
 * Which clock the viewer shows forecast times on, remembered between visits.
 *
 * Local is the visitor's own zone, as their browser names it, and where the
 * viewer opens: the public reads "Tue 15:00" as their own afternoon. UTC is a
 * switch away in the settings panel, for forecasters who work in it.
 *
 * Only valid times follow the choice. A run keeps its `00Z` name either way —
 * it is the model cycle's name, not a time anyone plans by (`runs.ts`).
 */

import { browserZone } from "./clock";
import { browserStorage, loadRemembered, saveRemembered } from "./storage";

export type TimeMode = "local" | "utc";

export const DEFAULT_TIME_MODE: TimeMode = "local";

export const STORAGE_KEY = "georiva-forecast-viewer:time";

/** What was stored, or the default when it is not a mode this viewer has. */
export function sanitizeTimeMode(raw: unknown): TimeMode {
  return raw === "local" || raw === "utc" ? raw : DEFAULT_TIME_MODE;
}

/** The IANA zone a mode reads times in. */
export function zoneOf(mode: TimeMode, local: string = browserZone()): string {
  return mode === "utc" ? "UTC" : local;
}

export function loadTimeMode(storage: Storage | null = browserStorage()): TimeMode {
  return loadRemembered(STORAGE_KEY, sanitizeTimeMode, storage);
}

export function saveTimeMode(mode: TimeMode, storage: Storage | null = browserStorage()): void {
  saveRemembered(STORAGE_KEY, mode, storage);
}
