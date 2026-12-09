import { describe, expect, it } from "vitest";
import { HOUR_MS, dayBoundaries, formatDayLabel, getZonedParts, localHourTicks } from "./timeAxis";

const utc = (s: string) => Date.parse(s);

describe("getZonedParts", () => {
  it("converts to Nairobi (UTC+3)", () => {
    const p = getZonedParts(utc("2026-09-16T22:00:00Z"), "Africa/Nairobi");
    expect(p).toMatchObject({ year: 2026, month: 9, day: 17, hour: 1, minute: 0 });
  });

  it("handles half-hour offsets (Kolkata, UTC+5:30)", () => {
    const p = getZonedParts(utc("2026-09-16T12:00:00Z"), "Asia/Kolkata");
    expect(p).toMatchObject({ hour: 17, minute: 30 });
  });
});

describe("localHourTicks", () => {
  it("lands ticks on local whole hours in a half-hour zone", () => {
    // 12:00Z is 17:30 in Kolkata, so the first whole hour is 18:00 local = 12:30Z
    const ticks = localHourTicks(utc("2026-09-16T12:00:00Z"), utc("2026-09-16T20:00:00Z"), "Asia/Kolkata", 1);
    expect(ticks[0]?.t).toBe(utc("2026-09-16T12:30:00Z"));
    expect(ticks.every((k) => getZonedParts(k.t, "Asia/Kolkata").minute === 0)).toBe(true);
  });

  it("filters by stride on local hour", () => {
    const ticks = localHourTicks(utc("2026-09-16T00:00:00Z"), utc("2026-09-16T23:00:00Z"), "Africa/Nairobi", 3);
    expect(ticks.map((k) => k.hour)).toEqual([3, 6, 9, 12, 15, 18, 21, 0, 3].slice(0, ticks.length));
    expect(ticks.every((k) => k.hour % 3 === 0)).toBe(true);
  });

  it("keeps ticks on local hours across a DST change (Europe/Paris, 2026-10-25)", () => {
    const ticks = localHourTicks(utc("2026-10-24T20:00:00Z"), utc("2026-10-25T10:00:00Z"), "Europe/Paris", 1);
    expect(ticks.length).toBeGreaterThanOrEqual(14);
    expect(ticks.every((k) => getZonedParts(k.t, "Europe/Paris").minute === 0)).toBe(true);
    // strictly increasing, no duplicates
    for (let i = 1; i < ticks.length; i++) {
      expect((ticks[i] as { t: number }).t - (ticks[i - 1] as { t: number }).t).toBe(HOUR_MS);
    }
  });

  it("returns nothing for an inverted range", () => {
    expect(localHourTicks(10, 5, "UTC")).toEqual([]);
  });
});

describe("dayBoundaries", () => {
  it("finds local midnight in Nairobi, not UTC midnight", () => {
    const b = dayBoundaries(utc("2026-09-16T12:00:00Z"), utc("2026-09-18T12:00:00Z"), "Africa/Nairobi");
    expect(b.map((d) => d.t)).toEqual([utc("2026-09-16T21:00:00Z"), utc("2026-09-17T21:00:00Z")]);
  });

  it("has 23 hours between boundaries on a spring-forward day", () => {
    const b = dayBoundaries(utc("2026-03-28T12:00:00Z"), utc("2026-03-31T12:00:00Z"), "Europe/Paris");
    const gaps = b.slice(1).map((d, i) => (d.t - (b[i] as { t: number }).t) / HOUR_MS);
    expect(gaps).toContain(23);
  });
});

describe("formatDayLabel", () => {
  it("uses the time zone for the day number", () => {
    const t = utc("2026-09-16T22:30:00Z");
    expect(formatDayLabel(t, "UTC", "en")).toContain("16");
    expect(formatDayLabel(t, "Africa/Nairobi", "en")).toContain("17");
  });
});
