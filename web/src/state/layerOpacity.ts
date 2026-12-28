/**
 * How opaque the layer on the map is, from the fader under the list of layers
 * and remembered between visits. One level for every quantity: it is how much
 * of the map a person wants to see through the data, whatever the data is.
 *
 * It stops short of nothing, so no one comes back to a map with its layer lost.
 */

import { browserStorage, loadRemembered, saveRemembered } from "./storage";

export const DEFAULT_LAYER_OPACITY = 0.85;
export const MIN_LAYER_OPACITY = 0.1;

export const STORAGE_KEY = "georiva-forecast-viewer:layer-opacity";

export function sanitizeLayerOpacity(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_LAYER_OPACITY;
  return Math.min(1, Math.max(MIN_LAYER_OPACITY, raw));
}

export const loadLayerOpacity = (storage: Storage | null = browserStorage()): number =>
  loadRemembered(STORAGE_KEY, sanitizeLayerOpacity, storage);

export const saveLayerOpacity = (opacity: number, storage: Storage | null = browserStorage()): void =>
  saveRemembered(STORAGE_KEY, opacity, storage);
