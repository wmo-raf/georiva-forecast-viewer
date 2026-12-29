import { describe, expect, it } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import { Together, zoomOffset } from "./together";

/** As much of a MapLibre map as the camera is moved by. */
class FakeMap {
  zoom = 4;
  center = { lng: 30, lat: 0 };
  listeners: Record<string, ((event: object) => void)[]> = {};
  constructor(public size: [number, number]) {}
  getContainer = () => ({ clientWidth: this.size[0], clientHeight: this.size[1] });
  getCenter = () => this.center;
  getZoom = () => this.zoom;
  getBearing = () => 0;
  getPitch = () => 0;
  on = (name: string, listener: (event: object) => void) => (this.listeners[name] ??= []).push(listener);
  fire = (name: string, event: object = {}) => this.listeners[name]?.forEach((l) => l(event));
  jumpTo = ({ center, zoom }: { center: [number, number]; zoom: number }) => {
    this.center = { lng: center[0], lat: center[1] };
    this.zoom = zoom;
    this.fire("move");
  };
}

const set = (...sizes: [number, number][]) => {
  const together = new Together();
  const maps = sizes.map((size) => new FakeMap(size));
  maps.forEach((map, key) => together.add(key, map as unknown as MapLibreMap));
  return { together, maps };
};

describe("maps moved together", () => {
  it("zooms a smaller map out until it holds the larger one's area", () => {
    expect(zoomOffset({ width: 400, height: 400 }, { width: 800, height: 800 })).toBe(-1);
    expect(zoomOffset({ width: 400, height: 200 }, { width: 800, height: 800 })).toBe(-2);
    expect(zoomOffset({ width: 0, height: 0 }, { width: 800, height: 800 })).toBe(0);
  });

  it("follows a move made on any of them, whichever its size", () => {
    const { maps } = set([800, 800], [400, 400], [400, 400]);
    expect(maps.map((m) => m.zoom)).toEqual([4, 3, 3]);
    maps[1].zoom = 5;
    maps[1].center = { lng: 36, lat: -1 };
    maps[1].fire("move", { originalEvent: {} });
    expect(maps.map((m) => m.zoom)).toEqual([6, 5, 5]);
    expect(maps[2].center).toEqual({ lng: 36, lat: -1 });
  });

  it("does not take a resize for a move, and keeps the view when the lead changes", () => {
    const { together, maps } = set([800, 800], [400, 400]);
    together.setLead(1);
    [maps[0].size, maps[1].size] = [maps[1].size, maps[0].size];
    for (const map of maps) {
      map.fire("move");
      map.fire("resize");
    }
    expect(maps.map((m) => m.zoom)).toEqual([3, 4]);
    expect(together.view?.zoom).toBe(4);
  });
});
