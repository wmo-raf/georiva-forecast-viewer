/**
 * Which quantity and which source are on the map.
 *
 * The source — the model — is the primary selection. Every model is offered,
 * in the operator's order, and every quantity; a quantity the current model
 * cannot draw is tagged with the model that would draw it, the first in that
 * order to bind it. Picking such a quantity moves to that model; picking a
 * model that lacks the quantity on the map moves to its first quantity. Pure
 * functions over the catalogue, so the rules are testable without a component.
 */

import type { Catalogue, ModelEntry, Quantity, Source } from "../api/types";

export interface Selection {
  quantity: string;
  source: string;
}

export function quantityOf(catalogue: Catalogue, slug: string): Quantity | undefined {
  return catalogue.quantities.find((q) => q.slug === slug);
}

export function sourcesFor(catalogue: Catalogue, quantity: string): Source[] {
  return quantityOf(catalogue, quantity)?.sources ?? [];
}

export function sourceOf(catalogue: Catalogue, selection: Selection): Source | undefined {
  return sourcesFor(catalogue, selection.quantity).find((s) => s.slug === selection.source);
}

/** The quantities `source` binds, in their order. */
function quantitiesOf(catalogue: Catalogue, source: string): Quantity[] {
  return catalogue.quantities.filter((q) => q.sources.some((s) => s.slug === source));
}

/**
 * The models the picker offers: every source in the operator's order that has
 * something here to draw. A source whose every binding is elsewhere (a vector
 * quantity the rail does not list, say) would open on an empty map.
 */
export function models(catalogue: Catalogue): ModelEntry[] {
  return catalogue.sources.filter((m) => quantitiesOf(catalogue, m.slug).length > 0);
}

/** The first model, and its first quantity. */
export function initialSelection(catalogue: Catalogue): Selection | null {
  const first = models(catalogue)[0];
  if (!first) return null;
  return { quantity: quantitiesOf(catalogue, first.slug)[0].slug, source: first.slug };
}

/**
 * The model `quantity` would be drawn by from `state`: the current one when it
 * binds the quantity, else the first that does.
 */
function modelFor(catalogue: Catalogue, state: Selection, quantity: string): Source | undefined {
  const sources = sourcesFor(catalogue, quantity);
  return sources.find((s) => s.slug === state.source) ?? sources[0];
}

/**
 * The tag under a quantity in the rail: the name of the model picking it would
 * move to, or null when the current model draws it.
 */
export function tagFor(catalogue: Catalogue, state: Selection, quantity: string): string | null {
  const model = modelFor(catalogue, state, quantity);
  return model && model.slug !== state.source ? model.name : null;
}

export function selectQuantity(catalogue: Catalogue, state: Selection, quantity: string): Selection {
  const model = modelFor(catalogue, state, quantity);
  return model ? { quantity, source: model.slug } : state;
}

export function selectSource(catalogue: Catalogue, state: Selection, source: string): Selection {
  if (sourcesFor(catalogue, state.quantity).some((s) => s.slug === source)) return { ...state, source };
  const first = quantitiesOf(catalogue, source)[0];
  return first ? { quantity: first.slug, source } : state;
}
