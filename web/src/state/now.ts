/**
 * Where a run's steps stand against the clock.
 *
 * A forecast is opened at now, not at its first step: the visitor wants what
 * is coming, and a run's early steps are hours behind by the time it is
 * published. "Now" is the start of the current hour, read as a UTC instant, so
 * the step it picks is the same whatever zone times are shown in: the current
 * hour's step where the run has one, else the next step after it.
 *
 * The past stays on the strip, dimmed, and reachable by stepping or scrubbing
 * back; only playback keeps to the forecast, wrapping back to now rather than
 * to the run's first step.
 */

import { type DayCell } from "./daystrip";
import { wallClock } from "./clock";

const HOUR_MS = 3_600_000;

/** The start of the hour `now` is in, as epoch milliseconds. */
function hourStart(now: Date): number {
  return Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
}

/**
 * The step a run opens at: the first at or after the start of the current
 * hour. A run already wholly behind now opens at its last step, the nearest to
 * now; a run with no steps at 0.
 */
export function openingStep(times: string[], now: Date): number {
  if (times.length === 0) return 0;
  const from = hourStart(now);
  const index = times.findIndex((t) => Date.parse(t) >= from);
  return index === -1 ? times.length - 1 : index;
}

/** Every step of the run is before the current hour: it forecasts nothing still to come. */
export function isStale(times: string[], now: Date): boolean {
  return times.length > 0 && Date.parse(times[times.length - 1]) < hourStart(now);
}

/**
 * The step playback moves to after `current`: the next one, wrapping at the end
 * to the now step rather than to the first, so a loop plays the forecast and
 * not the past. In a stale run the now step is the last, and wrapping to it
 * would stand still, so that one wraps to its first step.
 */
export function playNext(times: string[], current: number, now: Date): number {
  if (times.length === 0) return 0;
  if (current + 1 < times.length) return current + 1;
  return isStale(times, now) ? 0 : openingStep(times, now);
}

/**
 * Where the past ends and where now is, each as a fraction across the strip,
 * on the playhead's own axis: the day's cell, then the time of day within it,
 * in the strip's zone. `past` is the start of the current hour, the line the
 * opening step is chosen from; `now` the instant itself. Before the run's first
 * day both are 0, after its last both are 1.
 */
export function nowFractions(cells: DayCell[], now: Date, zone = "UTC"): { past: number; now: number } {
  if (cells.length === 0) return { past: 0, now: 0 };
  const place = (instant: Date) => {
    const clock = wallClock(instant, zone);
    const key = `${clock.year}-${String(clock.month).padStart(2, "0")}-${String(clock.day).padStart(2, "0")}`;
    const index = cells.findIndex((c) => c.key === key);
    if (index !== -1) return (index + (clock.hours * 60 + clock.minutes) / (24 * 60)) / cells.length;
    return key < cells[0].key ? 0 : 1;
  };
  return { past: place(new Date(hourStart(now))), now: place(now) };
}
