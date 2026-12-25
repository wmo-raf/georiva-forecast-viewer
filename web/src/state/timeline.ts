/**
 * The runs a user may open for one layer, and the steps inside each.
 *
 * Both come from one route: the runs route, asked about the layer's variable
 * (core #896). It knows which runs are complete and which is the latest
 * (ADR 0026), and which steps of each hold this variable — a run-total
 * accumulation has none at a run's first step, so a run's own times would offer
 * a step the map cannot draw. Only complete runs holding the variable are
 * offered, newest first. A run still arriving is never shown: the user sees the
 * previous run whole rather than a timeline that stops short.
 */

import type { Run, RunsResponse } from "../api/types";

export interface TimelineRun {
  reference_time: string;
  valid_times: string[];
  /** Which data each step holds, in the order of `valid_times`; absent where core lists none (core #1080). */
  data_versions?: string[];
}

export interface Timeline {
  runs: TimelineRun[];
  /** The reference time to open on, or null when no run is offered. */
  selected: string | null;
}

/**
 * `onScreen` is the run the user is looking at, or null on a first load: a
 * switch to another layer keeps it where the layer has it, then falls back to
 * the latest complete run, then to the newest run that holds the variable.
 */
export function buildTimeline(runs: RunsResponse, onScreen: string | null): Timeline {
  const offered = runs.runs
    .filter((r) => r.complete && (r.valid_times?.length ?? 0) > 0)
    .sort((a, b) => (a.reference_time < b.reference_time ? 1 : -1))
    .map((r) => ({ reference_time: r.reference_time, valid_times: r.valid_times ?? [], data_versions: r.data_versions }));
  const has = (referenceTime: string | null | undefined) =>
    !!referenceTime && offered.some((r) => r.reference_time === referenceTime);
  const latest = runs.latest_complete?.reference_time;
  const selected = has(onScreen) ? onScreen : has(latest) ? latest! : (offered[0]?.reference_time ?? null);
  return { runs: offered, selected };
}

/**
 * Which data `run` holds at `time`, for the texture's address: a corrected
 * step has another, so its texture is fetched again. Undefined where it is not
 * known, and where the two lists do not pair up — a version of another step
 * would only keep the texture out of every cache.
 */
export function dataVersion(run: Pick<Run, "valid_times" | "data_versions"> | null, time: string): string | undefined {
  const { valid_times: times, data_versions: versions } = run ?? {};
  if (!times || versions?.length !== times.length) return undefined;
  return versions[times.indexOf(time)];
}

/**
 * The time an overlay (wind, pressure) is drawn at: the step on screen if the
 * overlay holds it, else nothing — it leaves the map quietly rather than fail
 * or linger at the last step it had. `steps` is null until they are known, and
 * nothing is drawn until then, so no address is built for a step it may lack.
 */
export function overlayTime(steps: string[] | null, time: string | null): string | null {
  return time && steps?.includes(time) ? time : null;
}

/** The steps a vector pair can be drawn at: those both components hold. Null while either is unknown. */
export function pairSteps(u: string[] | null, v: string[] | null): string[] | null {
  if (!u || !v) return null;
  const held = new Set(v);
  return u.filter((time) => held.has(time));
}
