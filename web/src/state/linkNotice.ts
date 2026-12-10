/**
 * What an address asked for that the viewer could not open, and the notice
 * that says so (#958, core ADR 0063 §5).
 *
 * An address names a model, a quantity, a run and a time. Each may be gone by
 * the time it is opened: a model taken off, a run aged out, a step never made.
 * The viewer then opens the nearest thing it has — the run it opens on, at the
 * same moment — and says, once, what it showed instead, in the words the bar
 * uses for runs and times. An address that opened as asked says nothing.
 */

import { stepLabel } from "./daystrip";
import { formatRun } from "./runs";

/** One thing asked for, and what is shown instead: names for a model or quantity, instants for a run or time. */
export interface Swap {
  asked: string;
  shown: string;
}

export interface Missed {
  model?: Swap;
  quantity?: Swap;
  /** `at` is the moment shown in the run shown, when the time asked for is not itself missed. */
  run?: Swap & { at?: string | null };
  time?: Swap;
}

/** The notice for `missed`, with times in `zone`; null when nothing was missed. */
export function noticeText(missed: Missed, zone: string): string | null {
  const sentences: string[] = [];
  if (missed.model) {
    sentences.push(`The model “${missed.model.asked}” is not available here. Showing ${missed.model.shown}.`);
  }
  if (missed.quantity) {
    sentences.push(`${missed.quantity.asked} is not drawn for this model. Showing ${missed.quantity.shown}.`);
  }
  if (missed.run) {
    const at = missed.time?.shown ?? missed.run.at;
    const moment = at ? ` at ${stepLabel(at, zone)}` : "";
    sentences.push(
      `The ${formatRun(missed.run.asked)} run is no longer available. Showing ${formatRun(missed.run.shown)}${moment}.`,
    );
  } else if (missed.time) {
    sentences.push(
      `${stepLabel(missed.time.asked, zone)} is not in this run. ` +
        `Showing the nearest time, ${stepLabel(missed.time.shown, zone)}.`,
    );
  }
  return sentences.length ? sentences.join(" ") : null;
}
