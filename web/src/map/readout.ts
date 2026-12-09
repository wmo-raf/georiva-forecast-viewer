/**
 * The hover readout: the active layer's value under the mouse, and nothing else.
 *
 * One number and its unit — the lesson of the first attempt (#4), whose panel
 * carried the quantity, wind, model, step and place as well. Rounded as the
 * values under the town names are (`formatValue`), so the two never disagree.
 * The map's chrome says the rest.
 */

import { formatLimit, formatValue } from "./places";
import type { Reading } from "./sample";

export interface Readout {
  value: string;
  /** Blank for a quantity with no unit, which reads as the number alone. */
  unit: string;
}

/**
 * What the tooltip says for a reading, or null when there is none to say: a
 * pixel with no value is a nodata cell, outside the model's area or clip, or a
 * texture not yet loaded, and the sample cannot tell which — so it says
 * nothing rather than guess. A value the style draws transparent is still the
 * forecast's and is read; one beyond the variable's range is said as such, at
 * the limit's own precision: `< 0.5 mm`, `> 250 mm`.
 */
export function readout(reading: Reading | null, decimals: number, unit: string): Readout | null {
  if (!reading) return null;
  if ("below" in reading) return { value: `< ${formatLimit(reading.below)}`, unit };
  if ("above" in reading) return { value: `> ${formatLimit(reading.above)}`, unit };
  if (!Number.isFinite(reading.value)) return null;
  return { value: formatValue(reading.value, decimals), unit };
}

/**
 * Whether a pointer hovers: a mouse or a trackpad. Touch and pen have no hover
 * worth the name — a finger on the map is a pan — so they get no readout.
 */
export function hovers(event: Pick<PointerEvent, "pointerType">): boolean {
  return event.pointerType === "mouse";
}
