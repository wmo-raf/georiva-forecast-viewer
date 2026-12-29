/** What the single map and the compared ones both do to a MapLibre map already on screen. */
import { setWorkerUrl, type FilterSpecification, type Map as MapLibreMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { restyle, type BasemapName } from "./basemap";
import { VALUED_CLASSES } from "./places";

// `setWorkerUrl` is the one-time call every bundler needs: the ESM build loads
// its worker from a real URL, which `import.meta.url` cannot resolve inside
// Vite's module graph.
setWorkerUrl(workerUrl);

/** The place classes the label layers draw, as a filter on the basemap's own tiles. */
export const VALUED_PLACES = ["match", ["get", "class"], VALUED_CLASSES, true, false] as FilterSpecification;

/**
 * Recolour a live map for another basemap (`restyle`): the same changes the
 * style was built with, so nothing — deck's layers, the names' data, the
 * symbols — is rebuilt. A layer the style lacks (the shadow, when off) is skipped.
 */
export function applyBasemap(map: MapLibreMap, name: BasemapName) {
  for (const change of restyle(name)) {
    if (!map.getLayer(change.layer)) continue;
    if ("filter" in change) map.setFilter(change.layer, change.filter);
    else if ("paint" in change) {
      map.setPaintProperty(
        change.layer,
        change.paint as Parameters<typeof map.setPaintProperty>[1],
        change.value as Parameters<typeof map.setPaintProperty>[2],
      );
    } else {
      // An unset layout property is its default; for visibility, that is shown.
      const value = change.value ?? (change.layout === "visibility" ? "visible" : undefined);
      map.setLayoutProperty(
        change.layer,
        change.layout as Parameters<typeof map.setLayoutProperty>[1],
        value as Parameters<typeof map.setLayoutProperty>[2],
      );
    }
  }
}
