<script setup lang="ts">
/**
 * One of a comparison's maps: the basemap, one model's raster, its towns'
 * values, and the marked place. No wind, pressure, areas or symbols, which are
 * the single map's (`MapView.vue`).
 *
 * It draws and nothing more: which texture, and why there is none, is
 * `compareStore.ts`'s, and the camera is shared by them all (`map/together.ts`).
 * The raster is painted through the reference's colour table, laid out again
 * for this texture's own codes (`recolour`).
 *
 * The mouse marks a place on every map, and the mark stays where the mouse left
 * the maps, so it can be read while playing or changing the layout. A tap marks
 * one as well.
 */
import { MapLibreOverlay } from "@deck.gl/maplibre";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ImageInterpolation, RasterLayer } from "weatherlayers-gl";
import type { ViewerConfig } from "../api/types";
import { DATA_ANCHOR_ID, PLACES_SOURCE_ID, viewerBasemap } from "../map/basemap";
import { LAYER_UNSCALE, layerPalette } from "../map/colourTable";
import { applyBasemap, VALUED_PLACES } from "../map/live";
import { openingOptions, resetMove } from "../map/openingView";
import { placesWithValues } from "../map/places";
import { hovers } from "../map/readout";
import { readScalar } from "../map/sample";
import type { Together } from "../map/together";
import { attachMap, keptView } from "../map/zoom";
import { recolour } from "../state/compare";
import { type Cell, useCompare } from "../state/compareStore";
import { useViewer } from "../state/store";
import { delayed } from "../ui/delayed";

const props = defineProps<{ cell: Cell; config: ViewerConfig; together: Together }>();

const viewer = useViewer();
const compare = useCompare();
const container = ref<HTMLDivElement | null>(null);
let map: maplibregl.Map | null = null;
let overlay: MapLibreOverlay | null = null;

/** Room kept around the opening box: no chrome covers these maps. */
const PADDING = { top: 16, right: 16, bottom: 16, left: 16 };

const frame = computed(() => compare.frames[props.cell.key] ?? null);
/** The texture on the map, while it is one of the quantity chosen. */
const texture = computed(() => (frame.value && frame.value.layer === props.cell.layer ? frame.value.texture : null));
const encoding = computed(() => props.cell.parameter?.["x-georiva"].encoding);

const palette = computed(() => {
  if (!compare.scale.value || !texture.value) return null;
  const table = recolour(compare.scale.value, texture.value.unscale, encoding.value);
  return table ? layerPalette(table) : null;
});

function repaint() {
  const layers =
    texture.value && palette.value
      ? [
          new RasterLayer({
            id: "forecast-raster",
            beforeId: DATA_ANCHOR_ID,
            image: texture.value.image,
            bounds: texture.value.bounds,
            imageUnscale: LAYER_UNSCALE,
            imageInterpolation: ImageInterpolation.LINEAR,
            imageSmoothing: 0,
            palette: palette.value,
            opacity: viewer.state.layerOpacity,
            pickable: false,
          }),
        ]
      : [];
  overlay?.setProps({ layers });
}

watch([texture, palette, () => viewer.state.layerOpacity], repaint);
watch(viewer.basemap, (name) => map && applyBasemap(map, name));

// ---- the towns' values ----

let placesQueued = false;

/** At most once per animation frame: tile arrivals come in bursts, and a burst is one refill. */
function refreshPlaces() {
  if (placesQueued || !map) return;
  placesQueued = true;
  requestAnimationFrame(() => {
    placesQueued = false;
    const target = map?.getSource<GeoJSONSource>(PLACES_SOURCE_ID);
    if (!map || !target) return;
    const places = map.querySourceFeatures("openmaptiles", { sourceLayer: "place", filter: VALUED_PLACES });
    const shown = texture.value;
    const valueAt = (lon: number, lat: number) => (shown ? readScalar(shown, lon, lat, encoding.value) : null);
    target.setData(placesWithValues(places, valueAt, compare.quantity.value?.decimals ?? 0));
  });
}

watch([texture, () => compare.quantity.value?.decimals], refreshPlaces);

// ---- the marked place ----

/** Bumped as the camera or the map's size changes, so the mark is placed again. */
const moved = ref(0);

function mark(x: number, y: number) {
  if (!map) return;
  const { lng, lat } = map.unproject([x, y]);
  compare.point.value = { lon: lng, lat };
}

function onPointerMove(event: PointerEvent) {
  // A button held is a map being panned or dragged, not a place being pointed at.
  if (!hovers(event) || event.buttons || !container.value) return;
  const box = container.value.getBoundingClientRect();
  mark(event.clientX - box.left, event.clientY - box.top);
}

/** The tip's half width and height, to keep it on the map. */
const TIP = { half: 56, height: 46 };

const marked = computed(() => {
  void moved.value;
  const at = compare.point.value;
  if (!at || !map || !container.value) return null;
  const { x, y } = map.project([at.lon, at.lat]);
  const { clientWidth: width, clientHeight: height } = container.value;
  if (x < 0 || y < 0 || x > width || y > height) return null;
  return { x, y, tip: Math.min(width - TIP.half, Math.max(TIP.half, x)), below: y < TIP.height };
});

const reading = computed(() => compare.readings.value[props.cell.key] ?? null);

// ---- what the map says of itself ----

const busy = computed(() => props.cell.loading || (!!props.cell.url && frame.value?.url !== props.cell.url && !frame.value?.error));
const showBusy = delayed(busy, 300);

const message = computed(
  () =>
    props.cell.message ??
    (frame.value?.error ? { title: "Could not be loaded", detail: "The other models are not held up.", retry: true } : null),
);

// ---- the map ----

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** The toolbar's reset. Said to be the user's, so the other maps follow it. */
function resetView() {
  if (!map) return;
  const move = resetMove(props.config.default_view, PADDING, reducedMotion());
  if ("fit" in move) map.fitBounds(move.fit, move.options, { byUser: true });
  else map.easeTo(move.ease, { byUser: true });
}

/** The toolbar drives the reference's map, and the others follow. */
function lead() {
  if (!map || !props.cell.reference) return;
  props.together.setLead(props.cell.key);
  attachMap(map, resetView);
}

watch(() => props.cell.reference, lead);

onMounted(() => {
  if (!container.value) return;
  map = new maplibregl.Map({
    container: container.value,
    style: viewerBasemap({ shoreShadow: props.config.shore_shadow, basemap: viewer.basemap.value }),
    ...(props.together.view ?? keptView() ?? openingOptions(props.config.default_view, PADDING)),
    // A small map beside a large one is zoomed out further than any map is alone.
    minZoom: -2,
    attributionControl: { compact: true },
  });
  // The credit starts as its ⓘ alone, as on a phone: four open ones would cover the maps.
  const credit = container.value.querySelector(".maplibregl-ctrl-attrib");
  map.once("idle", () => credit?.classList.remove("maplibregl-compact-show"));
  props.together.add(props.cell.key, map);
  lead();
  container.value.addEventListener("pointermove", onPointerMove);
  map.on("click", ({ point }) => mark(point.x, point.y));
  map.on("move", () => moved.value++);
  map.on("resize", () => moved.value++);
  map.on("moveend", refreshPlaces);
  map.on("sourcedata", (event) => {
    if (event.sourceId === "openmaptiles" && event.isSourceLoaded) refreshPlaces();
  });
  map.once("load", () => {
    overlay = new MapLibreOverlay({ interleaved: true, layers: [] });
    map!.addControl(overlay);
    repaint();
    refreshPlaces();
  });
});

onBeforeUnmount(() => {
  props.together.remove(props.cell.key);
  map?.remove();
  map = null;
  overlay = null;
});
</script>

<template>
  <div class="cmp-map">
    <div ref="container" class="map"></div>
    <div v-if="showBusy" class="map-busy" role="progressbar" :aria-label="`Loading ${cell.name}`"></div>
    <template v-if="marked && !message">
      <span class="cmp-map__mark" aria-hidden="true" :style="{ transform: `translate(${marked.x}px, ${marked.y}px)` }"></span>
      <div
        v-if="reading"
        class="readout cmp-map__tip"
        :class="{ 'cmp-map__tip--below': marked.below }"
        :style="{ transform: `translate(${marked.tip}px, ${marked.y}px)` }"
      >
        <span class="readout__value">{{ reading.value }}</span>
        <span v-if="reading.unit" class="readout__unit">{{ reading.unit }}</span>
        <span v-if="reading.difference" class="cmp-map__difference" :class="`cmp-map__difference--${reading.difference.sign}`">
          {{ reading.difference.text }}
        </span>
      </div>
    </template>
    <div v-if="cell.note && !message" class="cmp-map__note">{{ cell.note }}</div>
    <div v-if="message" class="cmp-map__message" role="status">
      <strong>{{ message.title }}</strong>
      <span v-if="message.detail">{{ message.detail }}</span>
      <button v-if="message.retry" type="button" class="cmp__pill" @click="compare.retry(cell.key)">Try again</button>
    </div>
  </div>
</template>
