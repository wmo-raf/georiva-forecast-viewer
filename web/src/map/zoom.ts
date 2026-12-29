/**
 * The toolbar's zoom and reset buttons, which stand in for MapLibre's own control.
 *
 * The map lives inside `MapView` and the buttons in `Toolbar`, so the map is
 * attached here once it exists and the buttons read and drive it through this
 * module. The current zoom is mirrored on every change, so a button greys out
 * at the limit whether the map got there by the button, the wheel or a pinch.
 *
 * Reset is `MapView`'s to perform, because only it can measure the chrome a
 * fitted box must clear; it hands the move over with the map.
 */
import type { Map as MapLibreMap } from "maplibre-gl";
import { computed, ref, shallowRef } from "vue";

const map = shallowRef<MapLibreMap | null>(null);
const zoom = ref(0);
let reset: (() => void) | null = null;

function sync() {
  if (map.value) zoom.value = map.value.getZoom();
}

/** Where a map looks. */
export interface MapView {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
}

/** Where the last map was looking, so the one that takes its place opens there: the single map, or a comparison's. */
let kept: MapView | null = null;

export const keepView = (view: MapView | null) => (kept = view);
export const keptView = () => kept;

export function viewOf(map: MapLibreMap): MapView {
  const { lng, lat } = map.getCenter();
  return { center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
}

/** Called by `MapView` with its map and how to reset it, and with `null` when it is torn down. */
export function attachMap(next: MapLibreMap | null, resetView: (() => void) | null = null) {
  map.value?.off("zoom", sync);
  map.value = next;
  reset = next ? resetView : null;
  next?.on("zoom", sync);
  sync();
}

export function useZoom() {
  return {
    ready: computed(() => map.value !== null),
    canZoomIn: computed(() => !!map.value && zoom.value < map.value.getMaxZoom()),
    canZoomOut: computed(() => !!map.value && zoom.value > map.value.getMinZoom()),
    // Marked as the user's, like a wheel or a pinch: a pending framing gives way to it.
    zoomIn: () => map.value?.zoomIn(undefined, { byUser: true }),
    zoomOut: () => map.value?.zoomOut(undefined, { byUser: true }),
    resetView: () => reset?.(),
  };
}
