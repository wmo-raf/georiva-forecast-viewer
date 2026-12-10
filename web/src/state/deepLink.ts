/**
 * Where a link asks the viewer to open (core ADR 0063), and the view it writes back (#53).
 *
 * The plugin's `links.py` writes the link; its query names are the plugin's
 * `deep_link.json`, and a test asserts `PARAMS` is that file. The link is read
 * once, on load, and is where the viewer starts — never a promise: a model or
 * quantity this visitor cannot be shown, or one since removed, opens the
 * viewer's usual view and says nothing.
 *
 * A link may also name a run and a valid time (core #958): the run a dataset
 * page lists, or one item's. The viewer opens that run and step where it
 * offers them (`linkedMoment`) — it offers complete runs only — and its usual
 * ones where it does not.
 *
 * The viewer writes its view back under the same names (`writeDeepLink`, #53),
 * run and step included, so a copied address opens where the visitor is, not
 * where they arrived.
 */

import type { Catalogue } from "../api/types";
import { models, type Selection } from "./selection";
import type { Timeline } from "./timeline";
import { isWeather } from "./weather";

export const PARAMS = {
  source: "source",
  quantity: "quantity",
  overlay: "overlay",
  wind: "wind",
  run: "run",
  time: "time",
} as const;

export interface DeepLink {
  source: string | null;
  quantity: string | null;
  /** The link asks for the wind overlay to be drawn, for this visit. */
  wind: boolean;
  /** The run and valid time to open at, as the link wrote them (core #958). */
  run: string | null;
  time: string | null;
}

/**
 * The view on screen, as written to the address: a selection, whether wind is
 * drawn over it, and the run and time on screen — null while they are not yet known.
 */
export type View = Selection & { wind: boolean; run?: string | null; time?: string | null };

/** An address may name several overlays; the viewer reads, and writes, only wind among them. */
const asksForWind = (params: URLSearchParams) => params.getAll(PARAMS.overlay).includes(PARAMS.wind);

export const NO_LINK: Readonly<DeepLink> = Object.freeze({
  source: null,
  quantity: null,
  wind: false,
  run: null,
  time: null,
});

/** `time` as the address writes it, in UTC: `2026-03-01T06:00:00Z`; as it is when it is not a time. */
function utc(time: string): string {
  const at = Date.parse(time);
  return Number.isNaN(at) ? time : new Date(at).toISOString().replace(".000Z", "Z");
}

/** Whether two times are one instant, however each is written (`Z` or `+00:00`); never for one that is not a time. */
function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const at = Date.parse(a);
  return !Number.isNaN(at) && at === Date.parse(b);
}

/** The link in `search` (a `location.search`), or none. */
export function readDeepLink(search: string): DeepLink {
  const params = new URLSearchParams(search);
  return {
    source: params.get(PARAMS.source) || null,
    quantity: params.get(PARAMS.quantity) || null,
    wind: asksForWind(params),
    run: params.get(PARAMS.run) || null,
    time: params.get(PARAMS.time) || null,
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
 * The run and step `link` opens at in `timeline` — the first layer's, as
 * `buildTimeline` offered it — or null when it names no run the viewer offers.
 *
 * A run it names opens at the time it names, or at its first step when it
 * names none the run holds. A time alone is looked for in the run the viewer
 * opens on anyway. An incomplete or aged-out run is not offered, and the
 * viewer opens its usual run and step instead.
 */
export function linkedMoment(timeline: Timeline, link: DeepLink): { run: string; step: number } | null {
  if (!link.run && !link.time) return null;
  const run = link.run
    ? timeline.runs.find((r) => sameInstant(r.reference_time, link.run))
    : timeline.runs.find((r) => r.reference_time === timeline.selected);
  if (!run) return null;
  const step = run.valid_times.findIndex((t) => sameInstant(t, link.time));
  return { run: run.reference_time, step: Math.max(step, 0) };
}

/**
 * `search` with `view` written over whatever link it held. Every other
 * parameter is kept, in place. The wind overlay is asked for while it is drawn
 * and the request taken out when it is not; another overlay is not the
 * viewer's to remove. The run and step on screen are written in UTC; while
 * they are not yet known — a layer still loading — what the address holds is kept.
 */
export function writeDeepLink(search: string, view: View): string {
  const params = new URLSearchParams(search);
  params.set(PARAMS.source, view.source);
  params.set(PARAMS.quantity, view.quantity);
  if (view.wind && !asksForWind(params)) params.append(PARAMS.overlay, PARAMS.wind);
  if (!view.wind) params.delete(PARAMS.overlay, PARAMS.wind);
  if (view.run) params.set(PARAMS.run, utc(view.run));
  if (view.time) params.set(PARAMS.time, utc(view.time));
  // A colon is legal in a query, and URLSearchParams escapes it anyway: left
  // bare, Weather's slug (`:weather`) reads as itself in a shared address.
  const query = params.toString().replace(/%3A/gi, ":");
  return query ? `?${query}` : "";
}

/** Writes `view` to the page's own address, replacing its history entry; nothing outside a browser. */
export function writePageDeepLink(view: View) {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const search = writeDeepLink(location.search, view);
  if (search === location.search) return;
  try {
    history.replaceState(history.state, "", `${location.pathname}${search}${location.hash}`);
  } catch {
    // Playback writes every step, and a browser may refuse calls that come too
    // fast (Safari throws): the next step writes the address again.
  }
}
