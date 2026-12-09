/**
 * The operator's opening view: where the map is when the viewer opens, and
 * where the toolbar's reset button takes it back to.
 *
 * The server sends it one of two ways (`default_view`): a centre and zoom, or
 * a box — a country, several countries or a box typed in, which the server has
 * already turned into one west, south, east, north. A box is fitted the way a
 * model's area is framed (`framing.ts`): clear of the chrome over the map, and
 * no closer than `FIT_MAX_ZOOM`, so a small island state does not open at
 * street level.
 *
 * Reset moves the camera and nothing else — not the layer, the time or the
 * model, which are the visitor's — and goes to the opening view whatever is on
 * screen, so it does one thing everywhere.
 */
import { FIT_DURATION_MS, FIT_MAX_ZOOM, type Extent, type Padding } from "./framing";

export type OpeningView = { center: [number, number]; zoom: number } | { bounds: Extent };

/** The map's options for opening there, at once. */
export type OpeningOptions =
  | { center: [number, number]; zoom: number }
  | { bounds: [[number, number], [number, number]]; fitBoundsOptions: { padding: Padding; maxZoom: number } };

/** How reset gets there: fit a box, or ease to a centre and zoom. North up and flat either way. */
export type ResetMove =
  | {
      fit: [[number, number], [number, number]];
      options: { padding: Padding; maxZoom: number; bearing: 0; pitch: 0; duration: number };
    }
  | { ease: { center: [number, number]; zoom: number; bearing: 0; pitch: 0; duration: number } };

function corners([west, south, east, north]: Extent): [[number, number], [number, number]] {
  return [
    [west, south],
    [east, north],
  ];
}

export function openingOptions(view: OpeningView, padding: Padding): OpeningOptions {
  if ("bounds" in view) return { bounds: corners(view.bounds), fitBoundsOptions: { padding, maxZoom: FIT_MAX_ZOOM } };
  return { center: view.center, zoom: view.zoom };
}

/** `reduced` is the visitor's reduced-motion preference: the map jumps rather than flies. */
export function resetMove(view: OpeningView, padding: Padding, reduced: boolean): ResetMove {
  const duration = reduced ? 0 : FIT_DURATION_MS;
  if ("bounds" in view) {
    return { fit: corners(view.bounds), options: { padding, maxZoom: FIT_MAX_ZOOM, bearing: 0, pitch: 0, duration } };
  }
  return { ease: { center: view.center, zoom: view.zoom, bearing: 0, pitch: 0, duration } };
}
