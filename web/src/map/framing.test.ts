import { describe, expect, it } from "vitest";
import { Framer, extentOf, fitPadding, inside, panIntoView, type Extent } from "./framing";

const KENYA: Extent = [33.9, -4.7, 41.9, 5.1];
const WORLD: Extent = [-180, -90, 180, 90];
const AFRICA_VIEW: Extent = [-20, -35, 55, 38];
const NAIROBI_VIEW: Extent = [36.5, -1.6, 37.1, -1.0];

describe("whether the data is already on screen", () => {
  it("is when the whole view lies inside the bounds", () => {
    expect(inside(NAIROBI_VIEW, KENYA)).toBe(true);
  });

  it("is not when any edge of the view is outside them", () => {
    expect(inside(AFRICA_VIEW, KENYA)).toBe(false);
    expect(inside([40, -2, 45, 2], KENYA)).toBe(false);
  });

  it("always is for a global model", () => {
    expect(inside(AFRICA_VIEW, WORLD)).toBe(true);
    expect(inside(NAIROBI_VIEW, WORLD)).toBe(true);
  });
});

describe("reading a bounding box", () => {
  it("takes the first box of EDR's nested list", () => {
    expect(extentOf([[33.9, -4.7, 41.9, 5.1]])).toEqual(KENYA);
  });

  it("takes a flat box as it is", () => {
    expect(extentOf([33.9, -4.7, 41.9, 5.1])).toEqual(KENYA);
  });

  it("is nothing for anything that is not four numbers", () => {
    expect(extentOf(undefined)).toBeNull();
    expect(extentOf([])).toBeNull();
    expect(extentOf([[1, 2, 3]])).toBeNull();
    expect(extentOf([1, 2, "3", 4])).toBeNull();
  });
});

describe("the room the chrome leaves", () => {
  it("keeps the area clear of the bottom bar, and of the rail while it is open", () => {
    expect(fitPadding({ layout: "desktop", railOpen: true })).toEqual({ top: 40, right: 40, bottom: 140, left: 230 });
    expect(fitPadding({ layout: "desktop", railOpen: false }).left).toBe(40);
  });

  it("on a phone held upright, keeps it between the choices and the time panel", () => {
    expect(fitPadding({ layout: "upright", railOpen: false })).toEqual({ top: 68, right: 16, bottom: 168, left: 16 });
  });

  it("on a phone held sideways, leaves a small phone's map room to fit anything in", () => {
    const { top, bottom } = fitPadding({ layout: "sideways", railOpen: false });
    expect(320 - top - bottom).toBeGreaterThan(100);
  });
});

describe("bringing a phone's popup into view", () => {
  const room = { left: 12, top: 64, right: 360, bottom: 500 };
  const box = (left: number, top: number) => ({ left, top, right: left + 200, bottom: top + 180 });

  it("leaves the map alone when it is in view already", () => {
    expect(panIntoView(box(50, 100), room)).toEqual([0, 0]);
  });

  it("pans the least that clears each edge", () => {
    expect(panIntoView(box(2, 20), room)).toEqual([-10, -44]);
    expect(panIntoView(box(200, 400), room)).toEqual([40, 80]);
  });

  it("keeps the top of one taller than the room, where its name and way out are", () => {
    expect(panIntoView({ left: 20, top: 90, right: 220, bottom: 700 }, room)).toEqual([0, 26]);
  });
});

describe("framing a switch", () => {
  it("fits once the new bounds arrive, when the view is not inside them", () => {
    const framer = new Framer();
    framer.request();
    expect(framer.arrived(AFRICA_VIEW, KENYA)).toEqual(KENYA);
    // Once only: the same bounds arriving again move nothing.
    expect(framer.arrived(AFRICA_VIEW, KENYA)).toBeNull();
  });

  it("does nothing when the view is already inside them", () => {
    const framer = new Framer();
    framer.request();
    expect(framer.arrived(NAIROBI_VIEW, KENYA)).toBeNull();
  });

  it("never moves for a global model", () => {
    const framer = new Framer();
    framer.request();
    expect(framer.arrived(AFRICA_VIEW, WORLD)).toBeNull();
  });

  it("gives way to a user who moved the map before the bounds came", () => {
    const framer = new Framer();
    framer.request();
    framer.userMoved();
    expect(framer.arrived(AFRICA_VIEW, KENYA)).toBeNull();
  });

  it("does nothing with bounds nobody asked to be framed", () => {
    expect(new Framer().arrived(AFRICA_VIEW, KENYA)).toBeNull();
  });

  it("takes a fresh switch after a move as a fresh request", () => {
    const framer = new Framer();
    framer.request();
    framer.userMoved();
    framer.request();
    expect(framer.arrived(AFRICA_VIEW, KENYA)).toEqual(KENYA);
  });
});
