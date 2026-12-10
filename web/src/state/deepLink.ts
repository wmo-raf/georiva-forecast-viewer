/**
 * Where a link from GeoRiva's dataset page asks the viewer to open (core ADR 0063).
 *
 * The plugin's `links.py` writes the link; its query names are the plugin's
 * `deep_link.json`, and a test asserts `PARAMS` is that file. The link is read
 * once, on load, and is where the viewer starts — never a promise: a model or
 * quantity this visitor cannot be shown, or one since removed, opens the
 * viewer's usual view and says nothing.
 *
 * The viewer writes its view back under the same names (`writeDeepLink`, #53),
 * so a copied address opens where the visitor is, not where they arrived. Run,
 * step and time are not written: they are core #958's.
 */

import type { Catalogue } from "../api/types";
import { models, type Selection } from "./selection";
import { isWeather } from "./weather";

export const PARAMS = {
  source: "source",
  quantity: "quantity",
  overlay: "overlay",
  wind: "wind",
} as const;

export interface DeepLink {
  source: string | null;
  quantity: string | null;
  /** The link asks for the wind overlay to be drawn, for this visit. */
  wind: boolean;
}

export const NO_LINK: Readonly<DeepLink> = Object.freeze({ source: null, quantity: null, wind: false });

/** The link in `search` (a `location.search`), or none. */
export function readDeepLink(search: string): DeepLink {
  const params = new URLSearchParams(search);
  return {
    source: params.get(PARAMS.source) || null,
    quantity: params.get(PARAMS.quantity) || null,
    wind: params.get(PARAMS.overlay) === PARAMS.wind,
  };
}

/** The link in the page's own address, or none outside a browser. */
export function pageDeepLink(): DeepLink {
  return typeof location === "undefined" ? NO_LINK : readDeepLink(location.search);
}

/**
 * The selection `link` opens on, or null when it names nothing `view` offers.
 *
 * A model and a quantity it draws open on both. A model alone — or with a
 * quantity it does not draw — opens on its first raster layer: a wind link asks
 * for wind over a layer, and Weather draws no wind.
 */
export function linkedSelection(view: Catalogue, link: DeepLink): Selection | null {
  if (!link.source) return null;
  const model = models(view).find((m) => m.slug === link.source);
  if (!model) return null;

  const drawn = view.quantities.filter((q) => q.sources.some((s) => s.slug === model.slug));
  const asked = link.quantity ? drawn.find((q) => q.slug === link.quantity) : undefined;
  const layer = asked ?? drawn.find((q) => !isWeather(q.slug)) ?? drawn[0];
  return layer ? { quantity: layer.slug, source: model.slug } : null;
}

/**
 * `search` with the view `link` describes written over whatever link it held.
 * Every other parameter is kept, in place. The wind overlay is asked for while
 * it is drawn and the request taken out when it is not; another overlay is not
 * the viewer's to remove.
 */
export function writeDeepLink(search: string, link: DeepLink): string {
  const params = new URLSearchParams(search);
  if (link.source) params.set(PARAMS.source, link.source);
  if (link.quantity) params.set(PARAMS.quantity, link.quantity);
  if (link.wind) params.set(PARAMS.overlay, PARAMS.wind);
  else if (params.get(PARAMS.overlay) === PARAMS.wind) params.delete(PARAMS.overlay);
  const query = params.toString();
  return query ? `?${query}` : "";
}
