/**
 * Yr's weather icons, given to MapLibre one at a time as the map asks for them.
 *
 * NRK's "outline" set — the one Yr's own map draws, its white rim keeping a
 * white cloud legible on a pale or grey ground — CC BY 4.0
 * (`assets/weather-symbols/SOURCE.md`). Its
 * files are named by NRK's id, so a `symbol_code` is looked up in NRK's own
 * map first (`symbolIds.ts`): `partlycloudy_night` is `03n.svg`.
 *
 * The SVGs are bundled as URLs (Vite inlines those under its 4 KiB limit as
 * `data:` URLs, which load the same way): a frame shows a few dozen distinct
 * codes out of eighty-odd, so an icon is loaded and rasterised only when a town
 * on screen first needs it — on MapLibre's `styleimagemissing` — at the screen's own
 * pixel ratio and at the largest size it is drawn, so it stays sharp on any
 * display at any zoom.
 *
 * A code with no icon (one this set does not have, or a typo upstream) is
 * simply never added: MapLibre draws the town's text without an icon, which
 * keeps its name and numbers on the map.
 */

import type { Map as MapLibreMap } from "maplibre-gl";
import { SYMBOL_IDS } from "./symbolIds";

/** The prefix that marks a style image as one of these icons. */
export const ICON_PREFIX = "yr:";

/**
 * Drawn size in CSS pixels, by zoom: small enough with a country in view that
 * as many towns fit as ever, larger once zoomed in and there is room. The map
 * scales the one image down (`icon-size` in `map/basemap.ts`), so it is
 * rasterised at the largest.
 */
export const ICON_SIZES: readonly [zoom: number, px: number][] = [
  [4, 36],
  [10, 52],
];

const RASTER_SIZE = Math.max(...ICON_SIZES.map(([, px]) => px));

/** The layer's `icon-size` stops: each drawn size as a fraction of the rasterised one. */
export const ICON_SCALE_STOPS: [number, number][] = ICON_SIZES.map(([zoom, px]) => [zoom, px / RASTER_SIZE]);

/** NRK id → bundled URL. */
const URLS: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../assets/weather-symbols/*.svg", { eager: true, query: "?url", import: "default" }),
  ).map(([path, url]) => [path.replace(/^.*\/(.+)\.svg$/, "$1"), url]),
);

/** The bundled icon for a met.no `symbol_code`, or undefined for a code NRK does not draw. */
export function iconUrl(symbolCode: string): string | undefined {
  const id = SYMBOL_IDS[symbolCode];
  return id === undefined ? undefined : URLS[id];
}

function rasterise(url: string, pixelRatio: number): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const size = Math.round(RASTER_SIZE * pixelRatio);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("no 2d context"));
      context.drawImage(image, 0, 0, size, size);
      resolve(context.getImageData(0, 0, size, size));
    };
    image.onerror = () => reject(new Error(`could not load ${url}`));
    image.src = url;
  });
}

/**
 * Answer `map`'s requests for weather icons.
 *
 * `relayout` is called after an icon lands: MapLibre does not retry a symbol
 * whose image was missing at layout, so the symbol source has to be set again
 * for the new icon to appear.
 */
export function serveWeatherIcons(map: MapLibreMap, relayout: () => void): void {
  const requested = new Set<string>();
  map.on("styleimagemissing", (event) => {
    const id = event.id;
    if (!id.startsWith(ICON_PREFIX) || requested.has(id)) return;
    requested.add(id);
    const url = iconUrl(id.slice(ICON_PREFIX.length));
    if (!url) return;
    const pixelRatio = window.devicePixelRatio || 1;
    rasterise(url, pixelRatio)
      .then((data) => {
        if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio });
        relayout();
      })
      .catch(() => {
        // Left out: the town keeps its text.
      });
  });
}
