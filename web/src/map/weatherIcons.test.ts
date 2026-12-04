import { describe, expect, it } from "vitest";
import { SYMBOL_IDS } from "./symbolIds";
import cloudy from "../assets/weather-symbols/04.svg?url";
import partlyCloudyNight from "../assets/weather-symbols/03n.svg?url";
import { ICON_SCALE_STOPS, ICON_SIZES, iconUrl } from "./weatherIcons";

describe("finding a symbol code's icon", () => {
  it("goes through NRK's id: partly cloudy at night is 03n", () => {
    // Compared with the file's own bundled URL: a small icon is inlined as `data:`.
    expect(iconUrl("partlycloudy_night")).toBe(partlyCloudyNight);
    expect(iconUrl("cloudy")).toBe(cloudy);
  });

  it("has a file for every code met.no can return", () => {
    const missing = Object.keys(SYMBOL_IDS).filter((code) => !iconUrl(code));
    expect(missing).toEqual([]);
    expect(Object.keys(SYMBOL_IDS)).toHaveLength(83);
  });

  it("has nothing for a code it does not know", () => {
    expect(iconUrl("sunnywithachanceofmeatballs")).toBeUndefined();
  });
});

describe("the icon's size by zoom", () => {
  it("is rasterised at its largest and scaled down from there, never up", () => {
    expect(Math.max(...ICON_SCALE_STOPS.map(([, scale]) => scale))).toBe(1);
    expect(ICON_SCALE_STOPS.every(([, scale]) => scale > 0 && scale <= 1)).toBe(true);
  });

  it("draws each zoom's size in CSS pixels: 36 with a country in view, 52 zoomed in", () => {
    const largest = Math.max(...ICON_SIZES.map(([, px]) => px));
    expect(ICON_SCALE_STOPS.map(([zoom, scale]) => [zoom, scale * largest])).toEqual([
      [4, 36],
      [10, 52],
    ]);
  });
});
