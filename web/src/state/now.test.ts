import { describe, expect, it } from "vitest";
import { dayCells } from "./daystrip";
import { isStale, nowFractions, openingStep, playNext } from "./now";

const at = (iso: string) => new Date(iso);

// A GFS 00Z run, 3-hourly over two days.
const threeHourly = Array.from({ length: 17 }, (_, i) => new Date(Date.UTC(2026, 11, 13, 3 * i)).toISOString());
// The same run hourly over its first day.
const hourly = Array.from({ length: 25 }, (_, i) => new Date(Date.UTC(2026, 11, 13, i)).toISOString());

describe("a run opens at now", () => {
  it("opens at the current hour when the run holds it", () => {
    expect(hourly[openingStep(hourly, at("2026-12-13T13:40:00Z"))]).toBe("2026-12-13T13:00:00.000Z");
  });

  it("opens at the next step when the current hour falls between steps", () => {
    expect(threeHourly[openingStep(threeHourly, at("2026-12-13T13:40:00Z"))]).toBe("2026-12-13T15:00:00.000Z");
  });

  it("opens at a step falling on the current hour exactly", () => {
    expect(threeHourly[openingStep(threeHourly, at("2026-12-13T12:00:00Z"))]).toBe("2026-12-13T12:00:00.000Z");
  });

  it("opens at the first step when the run is still all ahead", () => {
    expect(openingStep(threeHourly, at("2026-12-12T20:00:00Z"))).toBe(0);
  });

  it("opens at the last step when the run is all behind", () => {
    expect(openingStep(threeHourly, at("2026-12-16T09:00:00Z"))).toBe(threeHourly.length - 1);
  });

  it("opens at 0 when there are no steps", () => {
    expect(openingStep([], at("2026-12-13T13:40:00Z"))).toBe(0);
  });
});

describe("a run wholly behind now is stale", () => {
  it("is stale once its last step is before the current hour", () => {
    expect(isStale(threeHourly, at("2026-12-15T01:00:00Z"))).toBe(true);
  });

  it("is not stale while its last step is the current hour or later", () => {
    expect(isStale(threeHourly, at("2026-12-15T00:59:00Z"))).toBe(false);
  });

  it("is not stale with no steps", () => {
    expect(isStale([], at("2026-12-15T01:00:00Z"))).toBe(false);
  });
});

describe("play loops through the forecast from now", () => {
  const now = at("2026-12-13T13:40:00Z");
  const nowStep = openingStep(threeHourly, now);

  it("steps forward", () => {
    expect(playNext(threeHourly, nowStep, now)).toBe(nowStep + 1);
  });

  it("wraps from the last step to the now step, not the first", () => {
    expect(playNext(threeHourly, threeHourly.length - 1, now)).toBe(nowStep);
  });

  it("plays on from a past step the hand put it at", () => {
    expect(playNext(threeHourly, 1, now)).toBe(2);
  });

  it("wraps to the first step in a run wholly behind now, which would otherwise stand still", () => {
    expect(playNext(threeHourly, threeHourly.length - 1, at("2026-12-20T00:00:00Z"))).toBe(0);
  });

  it("stays at 0 with no steps", () => {
    expect(playNext([], 0, now)).toBe(0);
  });
});

describe("where now stands on the strip", () => {
  const cells = dayCells(threeHourly);

  it("shades the past to the start of the current hour, and marks now itself", () => {
    // Three cells (13th, 14th, 15th); 13:00 and 13:40 into the first.
    const { past, now } = nowFractions(cells, at("2026-12-13T13:40:00Z"));
    expect(past).toBeCloseTo(13 / 24 / 3);
    expect(now).toBeCloseTo((13 + 40 / 60) / 24 / 3);
  });

  it("reads the day in the strip's zone", () => {
    const local = dayCells(threeHourly, "Africa/Nairobi");
    // 22:30 UTC on the 13th is 01:30 on the 14th in Nairobi: the second of four cells.
    const { now } = nowFractions(local, at("2026-12-13T22:30:00Z"), "Africa/Nairobi");
    expect(now).toBeCloseTo((1 + 1.5 / 24) / local.length);
  });

  it("is at the start before the run's first day", () => {
    expect(nowFractions(cells, at("2026-12-12T13:00:00Z"))).toEqual({ past: 0, now: 0 });
  });

  it("is at the end after the run's last day", () => {
    expect(nowFractions(cells, at("2026-12-20T13:00:00Z"))).toEqual({ past: 1, now: 1 });
  });

  it("is at the start with no cells", () => {
    expect(nowFractions([], at("2026-12-13T13:00:00Z"))).toEqual({ past: 0, now: 0 });
  });
});
