/**
 * A run's steps grouped by day, for the strip along the bottom.
 *
 * One cell per day holding the indices of the steps that fall in it; the
 * playhead sits inside a cell at the step's hour of day, so a 3-hourly and
 * an hourly run read the same way. Days and hours are read in one zone, the
 * one the visitor chose (`timeSettings.ts`), passed to every function here:
 * the cells, the playhead and the label must agree on it, or a step would
 * sit in one day and be named in another. UTC when none is given.
 */

import { formatOffset, wallClock } from "./clock";

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface DayCell {
  /** `YYYY-MM-DD` in the strip's zone. */
  key: string;
  day: number;
  weekday: string;
  /** Indices into the run's valid times, in order. */
  steps: number[];
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dayCells(times: string[], zone = "UTC"): DayCell[] {
  const cells: DayCell[] = [];
  times.forEach((iso, index) => {
    const clock = wallClock(iso, zone);
    const key = `${clock.year}-${pad(clock.month)}-${pad(clock.day)}`;
    const last = cells[cells.length - 1];
    if (last && last.key === key) {
      last.steps.push(index);
    } else {
      cells.push({ key, day: clock.day, weekday: WEEKDAYS[clock.weekday], steps: [index] });
    }
  });
  return cells;
}

export function cellOf(cells: DayCell[], step: number): DayCell | undefined {
  return cells.find((c) => c.steps.includes(step));
}

/**
 * One step named in full: the day and the time of day, and the zone they are in.
 *
 * The strip's floating label says which step is on screen, and anything else
 * that names one should say it the same way. In the strip's zone, so the
 * label lines up with the cell it sits over, and with the module's own weekday
 * names rather than the viewer's locale. The zone is written as its offset at
 * that step (`UTC+3`), which every zone has, unlike an abbreviation; UTC
 * itself is written `UTC`.
 */
export function stepLabel(iso: string, zone = "UTC"): string {
  const { when, zone: suffix } = stepParts(iso, zone);
  return `${when} ${suffix}`;
}

/** The same name in its two parts, for a phone, which stacks the zone under the time. */
export function stepParts(iso: string, zone = "UTC"): { when: string; zone: string } {
  const clock = wallClock(iso, zone);
  const suffix = zone === "UTC" ? "UTC" : formatOffset(clock.offset);
  return { when: `${WEEKDAYS[clock.weekday]} ${clock.day} · ${pad(clock.hours)}:${pad(clock.minutes)}`, zone: suffix };
}

/** Where in its day a step falls, 0 at midnight to just under 1 at the end of the day. */
export function progressWithin(times: string[], step: number, zone = "UTC"): number {
  const clock = wallClock(times[step], zone);
  return (clock.hours * 60 + clock.minutes) / (24 * 60);
}

/**
 * The step nearest a point within one cell, the fraction measured across that
 * cell's own width. A click and a drag both land here, so picking a time by
 * either reads the same way.
 */
export function nearestStepInCell(times: string[], cell: DayCell, within: number, zone = "UTC"): number {
  let best = cell.steps[0];
  let distance = Infinity;
  for (const step of cell.steps) {
    const d = Math.abs(progressWithin(times, step, zone) - within);
    if (d < distance) {
      distance = d;
      best = step;
    }
  }
  return best;
}

/**
 * The inverse of the playhead: the step nearest a fraction across the whole
 * strip. The playhead's position is `(cellIndex + progressWithin) / cells`, so
 * the fraction picks the cell first and the hour within it second — the axis is
 * days, not steps, and an hourly run is read the same way as a 3-hourly one.
 * Outside the strip it gives the nearest end, which is what a drag past the
 * edge should hold on to.
 */
export function stepAtFraction(times: string[], cells: DayCell[], fraction: number, zone = "UTC"): number {
  if (cells.length === 0) return 0;
  // Just inside 1, so the far edge belongs to the last cell rather than to a
  // cell past the end of the strip.
  const clamped = Math.min(0.999999, Math.max(0, fraction));
  const place = clamped * cells.length;
  const index = Math.min(cells.length - 1, Math.floor(place));
  return nearestStepInCell(times, cells[index], place - index, zone);
}

/** How far the tooltip's arrow stays clear of its own rounded corners. */
const ARROW_INSET = 12;

export interface TooltipAnchor {
  /** The centre of the tooltip's box, in pixels across the strip. */
  left: number;
  /** The arrow's position within that box, in pixels from its left edge. */
  arrow: number;
}

/**
 * Where to put the tooltip and its arrow for a playhead at `playheadPx`.
 *
 * The box is held inside the strip so it never spills over the map, and the
 * arrow then moves within the box to stay over the playhead itself. The label
 * is a drag handle, so it must not sit over a step it does not hold: at the
 * ends the box stops and the arrow keeps pointing.
 */
export function tooltipAnchor(playheadPx: number, labelWidth: number, stripWidth: number): TooltipAnchor {
  const half = labelWidth / 2;
  if (labelWidth <= 0 || stripWidth <= 0) return { left: playheadPx, arrow: half };
  // A label wider than the strip has nowhere to be held; centre it and let the
  // arrow travel across it.
  const left = labelWidth >= stripWidth ? stripWidth / 2 : Math.min(stripWidth - half, Math.max(half, playheadPx));
  const reach = Math.max(ARROW_INSET, Math.min(labelWidth - ARROW_INSET, half + (playheadPx - left)));
  return { left, arrow: reach };
}

/**
 * Where to scroll the days so the playhead stays in view, or the current
 * scroll when it already is.
 *
 * The strip scrolls only once the playhead comes within `margin` of an edge,
 * and then only as far as puts it back at that margin: following it, not
 * centring it, so playback does not slide the whole strip on every frame. The
 * margin is held to half the viewport, so a viewport narrower than two margins
 * still has somewhere for the playhead to stand. All in pixels across the
 * scrolling content.
 */
export function followScroll(
  playheadPx: number,
  scrollLeft: number,
  viewportWidth: number,
  contentWidth: number,
  margin: number,
): number {
  const maxScroll = Math.max(0, contentWidth - viewportWidth);
  if (maxScroll === 0) return 0;
  const reach = Math.min(margin, viewportWidth / 2);
  let next = scrollLeft;
  if (playheadPx < scrollLeft + reach) next = playheadPx - reach;
  else if (playheadPx > scrollLeft + viewportWidth - reach) next = playheadPx - viewportWidth + reach;
  return Math.min(maxScroll, Math.max(0, next));
}
