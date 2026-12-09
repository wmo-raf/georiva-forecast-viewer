import { describe, expect, it } from "vitest";
import { FIT_DURATION_MS, FIT_MAX_ZOOM } from "./framing";
import { openingOptions, resetMove, type OpeningView } from "./openingView";

const PADDING = { top: 40, right: 40, bottom: 140, left: 230 };
const POINT: OpeningView = { center: [20, 0], zoom: 3 };
const KENYA: OpeningView = { bounds: [33.9, -4.7, 41.9, 5.1] };

describe("opening the map", () => {
  it("opens on a centre and zoom as given", () => {
    expect(openingOptions(POINT, PADDING)).toEqual({ center: [20, 0], zoom: 3 });
  });

  it("fits a box clear of the chrome, and no closer than a framing", () => {
    expect(openingOptions(KENYA, PADDING)).toEqual({
      bounds: [
        [33.9, -4.7],
        [41.9, 5.1],
      ],
      fitBoundsOptions: { padding: PADDING, maxZoom: FIT_MAX_ZOOM },
    });
  });
});

describe("resetting the view", () => {
  it("fits the box again, north up and flat", () => {
    expect(resetMove(KENYA, PADDING, false)).toEqual({
      fit: [
        [33.9, -4.7],
        [41.9, 5.1],
      ],
      options: { padding: PADDING, maxZoom: FIT_MAX_ZOOM, bearing: 0, pitch: 0, duration: FIT_DURATION_MS },
    });
  });

  it("eases back to a centre and zoom, north up and flat", () => {
    expect(resetMove(POINT, PADDING, false)).toEqual({
      ease: { center: [20, 0], zoom: 3, bearing: 0, pitch: 0, duration: FIT_DURATION_MS },
    });
  });

  it("jumps rather than flies for a visitor who asks for less motion", () => {
    const box = resetMove(KENYA, PADDING, true);
    const point = resetMove(POINT, PADDING, true);
    expect("fit" in box && box.options.duration).toBe(0);
    expect("ease" in point && point.ease.duration).toBe(0);
  });
});
