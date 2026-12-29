/**
 * One camera over several maps: panning or zooming any of them moves them all.
 *
 * What is shared is the view of the *lead* map, the reference's. Another map
 * shows the same centre, zoomed out by as much as it is smaller, so a small
 * map beside a large one covers about the same area rather than a crop of it.
 *
 * Only a move someone made is followed — a gesture carries its DOM event, and
 * the toolbar's buttons say `byUser` — so the moves made here, and the ones
 * MapLibre makes when a map is resized, never come back round.
 */
import type { Map as MapLibreMap, MapLibreEvent } from "maplibre-gl";
import { type MapView, viewOf } from "./zoom";

interface Size {
  width: number;
  height: number;
}

/** How far to zoom out, as a negative number of zoom levels, for `size` to hold what `lead` holds. */
export function zoomOffset(size: Size, lead: Size): number {
  if (size.width <= 0 || size.height <= 0 || lead.width <= 0 || lead.height <= 0) return 0;
  return Math.log2(Math.min(size.width / lead.width, size.height / lead.height));
}

const sizeOf = (map: MapLibreMap): Size => {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  return { width, height };
};

export class Together {
  private maps = new Map<number, MapLibreMap>();
  private lead: number | null = null;
  /** The lead's view, held here so that changing the lead changes nothing on screen. */
  view: MapView | null = null;

  add(key: number, map: MapLibreMap) {
    this.maps.set(key, map);
    this.lead ??= key;
    if (this.view) this.place(map);
    else this.read(map);
    map.on("move", (event: MapLibreEvent & { byUser?: boolean }) => {
      if (!event.originalEvent && !event.byUser) return;
      this.read(map);
      for (const other of this.maps.values()) if (other !== map) this.place(other);
    });
    map.on("resize", () => this.placeAll());
  }

  remove(key: number) {
    this.maps.delete(key);
    if (this.lead === key) this.lead = null;
  }

  setLead(key: number) {
    if (this.lead === key) return;
    this.lead = key;
    this.placeAll();
  }

  private offset(map: MapLibreMap): number {
    const lead = this.lead === null ? undefined : this.maps.get(this.lead);
    return lead && lead !== map ? zoomOffset(sizeOf(map), sizeOf(lead)) : 0;
  }

  private read(map: MapLibreMap) {
    const view = viewOf(map);
    this.view = { ...view, zoom: view.zoom - this.offset(map) };
  }

  private place(map: MapLibreMap) {
    if (this.view) map.jumpTo({ ...this.view, zoom: this.view.zoom + this.offset(map) });
  }

  private placeAll() {
    for (const map of this.maps.values()) this.place(map);
  }
}
