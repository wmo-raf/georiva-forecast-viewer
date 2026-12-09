import { describe, expect, it } from "vitest";
import { daylightSpans, sunTimes } from "./sun";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (iso: string) => Date.parse(iso);

/** Within a quarter of an hour of a published almanac time: what a chart column can show. */
function near(actual: number | undefined, expectedIso: string) {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - at(expectedIso))).toBeLessThan(15 * MINUTE);
}

describe("sunTimes", () => {
  it("finds Nairobi's sunrise and sunset, near the equator", () => {
    const sun = sunTimes(at("2026-12-09T12:00:00Z"), -1.2864, 36.8172);
    expect(sun.kind).toBe("rises");
    if (sun.kind !== "rises") return;
    near(sun.sunrise, "2026-12-09T03:15:00Z"); // 06:15 EAT
    near(sun.sunset, "2026-12-09T15:42:00Z"); // 18:42 EAT
  });

  it("follows the season far from the equator: London at midsummer", () => {
    const sun = sunTimes(at("2026-06-21T12:00:00Z"), 51.5074, -0.1278);
    if (sun.kind !== "rises") throw new Error("London has a sunrise in June");
    near(sun.sunrise, "2026-06-21T03:43:00Z");
    near(sun.sunset, "2026-06-21T20:21:00Z");
  });

  it("follows the season in the south: Cape Town at midsummer", () => {
    const sun = sunTimes(at("2026-12-21T12:00:00Z"), -33.9249, 18.4241);
    if (sun.kind !== "rises") throw new Error("Cape Town has a sunrise in December");
    near(sun.sunrise, "2026-12-21T03:32:00Z");
    near(sun.sunset, "2026-12-21T17:57:00Z");
  });

  it("says so when the sun never rises or never sets", () => {
    expect(sunTimes(at("2026-12-21T12:00:00Z"), 69.6492, 18.9553).kind).toBe("night");
    expect(sunTimes(at("2026-06-21T12:00:00Z"), 69.6492, 18.9553).kind).toBe("day");
  });
});

describe("daylightSpans", () => {
  const NAIROBI = { lat: -1.2864, lon: 36.8172 };
  const t0 = at("2026-12-09T12:00:00Z");
  const t1 = at("2026-12-12T18:00:00Z");
  const spans = daylightSpans(t0, t1, NAIROBI.lat, NAIROBI.lon);

  it("covers the chart end to end with no gap or overlap", () => {
    expect(spans[0]!.start).toBe(t0);
    expect(spans.at(-1)!.end).toBe(t1);
    for (let i = 1; i < spans.length; i++) expect(spans[i]!.start).toBe(spans[i - 1]!.end);
  });

  it("alternates day and night, one of each per day", () => {
    for (let i = 1; i < spans.length; i++) expect(spans[i]!.night).toBe(!spans[i - 1]!.night);
    // From 15:00 local on the 9th to 21:00 local on the 12th: four afternoons-to-dusk
    // or whole days, and four nights, the last cut short at 21:00.
    expect(spans.filter((s) => s.night)).toHaveLength(4);
    expect(spans.filter((s) => !s.night)).toHaveLength(4);
  });

  it("starts and ends each night at sunset and sunrise", () => {
    const night = spans.find((s) => s.night)!;
    const sun = sunTimes(night.start, NAIROBI.lat, NAIROBI.lon);
    if (sun.kind !== "rises") throw new Error("Nairobi has a sunset");
    expect(night.start).toBe(sun.sunset);
    expect(night.end - night.start).toBeGreaterThan(11 * HOUR);
    expect(night.end - night.start).toBeLessThan(13 * HOUR);
  });

  it("puts local midnight in a night and local noon in a day", () => {
    const midnight = at("2026-12-10T21:00:00Z");
    const noon = at("2026-12-11T09:00:00Z");
    expect(spans.find((s) => s.start <= midnight && midnight < s.end)!.night).toBe(true);
    expect(spans.find((s) => s.start <= noon && noon < s.end)!.night).toBe(false);
  });

  it("is one span across a polar night", () => {
    const polar = daylightSpans(at("2026-12-20T00:00:00Z"), at("2026-12-23T00:00:00Z"), 69.6492, 18.9553);
    expect(polar).toEqual([{ start: at("2026-12-20T00:00:00Z"), end: at("2026-12-23T00:00:00Z"), night: true }]);
  });

  it("is empty for an empty range", () => {
    expect(daylightSpans(t1, t0, NAIROBI.lat, NAIROBI.lon)).toEqual([]);
  });
});
