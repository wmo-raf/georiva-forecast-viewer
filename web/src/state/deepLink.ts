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
import type { Missed } from "./linkNotice";
import { openingStep } from "./now";
import { models, type Selection } from "./selection";
import type { Timeline } from "./timeline";
import { isWeather, nearestStep } from "./weather";

export const PARAMS = {
  source: "source",
  quantity: "quantity",
  overlay: "overlay",
  wind: "wind",
  run: "run",
  time: "time",
  compare: "compare",
  layout: "layout",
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
export function utc(time: string): string {
  const at = Date.parse(time);
  return Number.isNaN(at) ? time : new Date(at).toISOString().replace(".000Z", "Z");
}

/** `value` when it is a time, else null. */
export function readable(value: string | null): string | null {
  return value && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** Whether two times are one instant, however each is written (`Z` or `+00:00`); never for one that is not a time. */
export function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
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
    // A run or time that is not a time is ignored: no link the viewer or core writes has one.
    run: readable(params.get(PARAMS.run)),
    time: readable(params.get(PARAMS.time)),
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

/** Where a link's run and time open in a layer's timeline, and what of them it could not open. */
export interface LinkedMoment {
  run: string;
  step: number;
  missed: Pick<Missed, "run" | "time">;
}

/**
 * The run and step `link` opens at in `timeline` — the first layer's, as
 * `buildTimeline` offered it — or null when it names no run or time, or there
 * is no run to open.
 *
 * A run the viewer offers opens at the step nearest the time named, or at
 * now (`openingStep`) when none is. A run it does not offer — incomplete, or aged out —
 * opens as the run the viewer opens on anyway, at the step nearest the same
 * moment: the time is what was shared, the run only how old the forecast was.
 * `missed` says what was not opened as asked.
 */
export function linkedMoment(timeline: Timeline, link: DeepLink, now: Date): LinkedMoment | null {
  if (!link.run && !link.time) return null;
  const asked = link.run ? timeline.runs.find((r) => sameInstant(r.reference_time, link.run)) : undefined;
  const run = asked ?? timeline.runs.find((r) => r.reference_time === timeline.selected);
  if (!run) return null;
  const step = link.time ? nearestStep(run.valid_times, link.time) : openingStep(run.valid_times, now);
  const shown = run.valid_times[step];
  const missed: LinkedMoment["missed"] = {};
  if (link.run && !asked) missed.run = { asked: link.run, shown: run.reference_time, at: shown ?? null };
  if (link.time && shown && !sameInstant(shown, link.time)) missed.time = { asked: link.time, shown };
  return { run: run.reference_time, step, missed };
}

/**
 * The run and time a Weather `link` asked for that its symbols do not hold:
 * Weather has one run, the symbols', and opens at the time nearest the one
 * asked for (`nearestStep`), as a switch to Weather does.
 */
export function weatherMissed(times: string[], run: string, link: DeepLink): Pick<Missed, "run" | "time"> {
  const shown = link.time ? times[nearestStep(times, link.time)] : times[0];
  const missed: Pick<Missed, "run" | "time"> = {};
  if (link.run && run && !sameInstant(run, link.run)) missed.run = { asked: link.run, shown: run, at: shown ?? null };
  if (link.time && shown && !sameInstant(shown, link.time)) missed.time = { asked: link.time, shown };
  return missed;
}

/**
 * The model and quantity `link` asked for that `shown` is not: a model this
 * visitor is not offered, or a quantity the model does not draw. A model the
 * viewer does not know is named as the link wrote it; a quantity by its name
 * where the viewer knows one.
 */
export function selectionMissed(view: Catalogue, link: DeepLink, shown: Selection): Pick<Missed, "model" | "quantity"> {
  const nameOf = (slug: string) => view.quantities.find((q) => q.slug === slug)?.name ?? slug;
  if (link.source && link.source !== shown.source) {
    const model = models(view).find((m) => m.slug === shown.source);
    return { model: { asked: link.source, shown: model?.name ?? shown.source } };
  }
  if (link.source && link.quantity && link.quantity !== shown.quantity) {
    return { quantity: { asked: nameOf(link.quantity), shown: nameOf(shown.quantity) } };
  }
  return {};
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
  // One model on screen is no comparison (`compareLink.ts`).
  params.delete(PARAMS.compare);
  params.delete(PARAMS.layout);
  if (view.wind && !asksForWind(params)) params.append(PARAMS.overlay, PARAMS.wind);
  if (!view.wind) params.delete(PARAMS.overlay, PARAMS.wind);
  if (view.run) params.set(PARAMS.run, utc(view.run));
  if (view.time) params.set(PARAMS.time, utc(view.time));
  return queryOf(params);
}

/**
 * The query as the address shows it. A colon, a comma and an `@` are legal in
 * one, and URLSearchParams escapes them anyway: left bare, Weather's slug
 * (`:weather`) and a comparison's models read as themselves in a shared address.
 */
export function queryOf(params: URLSearchParams): string {
  const query = params.toString().replace(/%(3A|2C|40)/gi, (code) => decodeURIComponent(code));
  return query ? `?${query}` : "";
}

/** Writes `view` to the page's own address, replacing its history entry; nothing outside a browser. */
export function writePageDeepLink(view: View) {
  writePageSearch((search) => writeDeepLink(search, view));
}

/** Replaces the page's query with what `write` makes of it; nothing outside a browser. */
export function writePageSearch(write: (search: string) => string) {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const search = write(location.search);
  if (search === location.search) return;
  try {
    history.replaceState(history.state, "", `${location.pathname}${search}${location.hash}`);
  } catch {
    // Playback writes every step, and a browser may refuse calls that come too
    // fast (Safari throws): the next step writes the address again.
  }
}
