/**
 * A comparison in the page's address, so a copied URL opens it again.
 *
 *     ?source=gfs&quantity=t2m&time=…&compare=gfs,aifs@2026-12-28T18:00:00Z&layout=lead
 *
 * `compare` holds the models in order, the reference first, each with its run
 * only when someone picked one: without it the model opens on its newest, which
 * is what a link shared yesterday should do. `run` is the start time picked for
 * all of them, for a total since the run started. `source` is the reference, so
 * where models cannot be compared — a phone — the same link opens that one.
 */

import { type CompareLayout, isLayout, MAX_MODELS } from "./compare";
import { PARAMS, queryOf, readable, utc } from "./deepLink";

export interface ComparedModel {
  model: string;
  /** The run picked for it, or null for its newest. */
  run: string | null;
}

export interface CompareLink {
  models: ComparedModel[];
  quantity: string | null;
  time: string | null;
  layout: CompareLayout | null;
  /** The start time picked for every model. */
  run: string | null;
}

/** The comparison in `search`, or null when it names none. */
export function readCompareLink(search: string): CompareLink | null {
  const params = new URLSearchParams(search);
  const models: ComparedModel[] = [];
  for (const part of (params.get(PARAMS.compare) ?? "").split(",")) {
    const [model, run] = part.split("@");
    if (!model || models.length === MAX_MODELS || models.some((m) => m.model === model)) continue;
    models.push({ model, run: readable(run ?? null) });
  }
  if (models.length === 0) return null;
  const layout = params.get(PARAMS.layout);
  return {
    models,
    quantity: params.get(PARAMS.quantity) || null,
    time: readable(params.get(PARAMS.time)),
    layout: isLayout(layout) ? layout : null,
    run: readable(params.get(PARAMS.run)),
  };
}

/** `search` with the comparison written over whatever view it held. A time not yet known keeps the address's. */
export function writeCompareLink(search: string, link: CompareLink): string {
  const params = new URLSearchParams(search);
  if (link.models[0]) params.set(PARAMS.source, link.models[0].model);
  if (link.quantity) params.set(PARAMS.quantity, link.quantity);
  if (link.time) params.set(PARAMS.time, utc(link.time));
  if (link.run) params.set(PARAMS.run, utc(link.run));
  else params.delete(PARAMS.run);
  // No wind over compared maps.
  params.delete(PARAMS.overlay, PARAMS.wind);
  params.set(PARAMS.compare, link.models.map(({ model, run }) => (run ? `${model}@${utc(run)}` : model)).join(","));
  if (link.layout) params.set(PARAMS.layout, link.layout);
  return queryOf(params);
}
