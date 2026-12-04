import { describe, expect, it } from "vitest";
import { browserZone, formatOffset, wallClock } from "./clock";

describe("reading an instant on a zone's wall clock", () => {
  it("reads UTC as written", () => {
    expect(wallClock("2026-11-03T21:30:00Z", "UTC")).toEqual({
      year: 2026,
      month: 11,
      day: 3,
      weekday: 2,
      hours: 21,
      minutes: 30,
      offset: 0,
    });
  });

  it("moves to the next day in a zone ahead of UTC", () => {
    expect(wallClock("2026-11-03T21:00:00Z", "Africa/Nairobi")).toMatchObject({
      day: 4,
      weekday: 3,
      hours: 0,
      offset: 180,
    });
  });

  it("moves to the day before in a zone behind it", () => {
    expect(wallClock("2026-11-04T00:00:00Z", "Atlantic/Cape_Verde")).toMatchObject({
      day: 3,
      hours: 23,
      offset: -60,
    });
  });

  it("keeps a zone's half hours", () => {
    expect(wallClock("2026-11-03T00:00:00Z", "Asia/Kolkata")).toMatchObject({ hours: 5, minutes: 30, offset: 330 });
  });

  it("gives the offset in force at that instant, not today's", () => {
    expect(wallClock("2026-07-01T12:00:00Z", "Europe/London").offset).toBe(60);
    expect(wallClock("2026-12-01T12:00:00Z", "Europe/London").offset).toBe(0);
  });

  it("reads midnight as hour 0", () => {
    expect(wallClock("2026-11-04T00:00:00Z", "UTC").hours).toBe(0);
  });
});

describe("writing an offset", () => {
  it("writes whole hours with a sign, and zero as +0", () => {
    expect(formatOffset(180)).toBe("UTC+3");
    expect(formatOffset(-60)).toBe("UTC-1");
    expect(formatOffset(0)).toBe("UTC+0");
  });

  it("writes the minutes of a part-hour zone", () => {
    expect(formatOffset(330)).toBe("UTC+5:30");
    expect(formatOffset(-570)).toBe("UTC-9:30");
  });
});

describe("the browser's zone", () => {
  it("names a zone Intl can read", () => {
    expect(() => wallClock("2026-11-03T00:00:00Z", browserZone())).not.toThrow();
  });
});
