<script setup lang="ts">
/**
 * The map: a MapLibre basemap under what the viewer draws — the selected
 * scalar quantity as a WeatherLayers raster, the same model's 10 m wind as
 * animated particles and, when the user switches it on, its mean sea level
 * pressure as isobars and highs/lows (one texture for both).
 *
 * The basemap is the viewer's own, bundled rather than fetched (`map/basemap.ts`):
 * one dark grey ground, no variants, no operator override. Every deck layer
 * inserts before its `georiva-data-anchor`, so the data draws above the ground
 * and below the shore's shadow, the borders and the names. All carry the same
 * `beforeId` and so share one layer group: deck inserts them at a single point
 * in the style, in array order — raster, isobars, trails, H/L labels — and
 * nothing in the basemap can be placed between them.
 *
 * All of them come from value-encoded textures derived per request (core's
 * ADR 0021): one band for the scalar and for pressure, two for the wind pair
 * (core's #593). Codes, not colours: the colour table from EDR is applied on the
 * GPU, so a restyle repaints rather than refetches, the wind's u and v
 * survive the trip as numbers the particle layer can integrate, and isobars
 * and highs/lows are found in the pressure field itself.
 *
 * Each texture has its own slot, loaded independently and holding the last
 * frame that arrived. A step is "ready" only once all have settled, so
 * playback never runs ahead of the wind or the isobars; a failed load leaves
 * the frame on screen rather than blanking the map.
 *
 * A frame is painted through its own parameter, not the selection's
 * (`state/drawn.ts`): a quantity switch within one model keeps the old frame
 * up, in its own colours and under its own legend, until the new texture
 * lands, and then both change at once. A switch to another model clears the
 * map instead — its run, its times and its grid are not the old frame's.
 * A thin bar along the top edge says a frame is on its way, once the wait is
 * long enough to notice.
 *
 * Areas above or below thresholds are the page's own GeoJSON rather than a
 * texture (`state/areas.ts`), drawn in the style's own layers above all of
 * these. A step waits for them as it does for the rest.
 *
 * The scalar's slot also feeds the names: every city and town on screen
 * carries the value under it (`map/places.ts`), read off the texture already
 * drawn, so a value costs no request. They are refilled when the frame
 * changes, when the view settles and when basemap tiles arrive, and carry a
 * value only while the texture on screen is the selected source's variable —
 * a quantity switch keeps the old frame up until the new one lands, and its
 * numbers must not sit under the new legend meanwhile.
 *
 * The Weather layer draws nothing of the above: no raster, no wind, no
 * pressure — the store gives none of them a URL there. It draws the symbols
 * model's towns instead (`state.symbolsToDraw`), each with its Yr icon,
 * temperature and wind for the step on screen and its own name: the basemap's
 * name for the same place gives way (`spokenFor`), and every other basemap
 * name stays, so a country with no imported towns keeps all of its own.
 *
 * Under a mouse, a small tooltip says the active layer's value at the
 * cursor (`map/readout.ts`), read through the same reader as the names. Not in
 * Weather, not for touch, not while the map is dragged.
 *
 * In Weather a click asks for the forecast at a place (`state/pointForecast.ts`):
 * a town's own point and name when the click lands on its symbol, the clicked
 * point otherwise. A pin marks it, and the map's popup carries `PointPopup`
 * until the meteogram is switched on. While the meteogram covers the bottom
 * of the screen (`bottomInset`), the map pans just enough to keep the pin
 * above it.
 */
import { MapLibreOverlay } from "@deck.gl/maplibre";
// MapLibre 6 is ESM-only and has no default export, so the namespace import.
// `setWorkerUrl` is the one-time call every bundler needs: the ESM build loads
// its worker from a real URL, which `import.meta.url` cannot resolve inside
// Vite's module graph.
import * as maplibregl from "maplibre-gl";
import { setWorkerUrl, type FilterSpecification, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type ComputedRef, type Ref } from "vue";
import { ContourLayer, HighLowLayer, ImageInterpolation, ImageType, ParticleLayer, RasterLayer } from "weatherlayers-gl";
import { loadShapes } from "../api/client";
import type { PressureOverlay, ViewerConfig } from "../api/types";
import type { Frame } from "../state/drawn";
import { delayed } from "../ui/delayed";
import { LAYER_UNSCALE, layerPalette, renderContractGap } from "../map/colourTable";
import {
  AREAS_LAYER_IDS,
  AREAS_SOURCE_ID,
  DATA_ANCHOR_ID,
  PLACES_SOURCE_ID,
  WEATHER_SYMBOLS_LAYER_ID,
  WEATHER_SYMBOLS_SOURCE_ID,
  restyle,
  viewerBasemap,
} from "../map/basemap";
import { highLowRadiusKm, pressureLabel, pressureSmoothing } from "../map/highlow";
import { isobarPalette } from "../map/isobars";
import { particleCount, type Bounds } from "../map/particles";
import { placesWithValues, VALUED_CLASSES } from "../map/places";
import { hovers, readout } from "../map/readout";
import { readScalar } from "../map/sample";
import { spokenFor } from "../map/symbols";
import { loadTexture, type Texture } from "../map/texture";
import { FIT_DURATION_MS, FIT_MAX_ZOOM, Framer, fitPadding, panIntoView, type Extent } from "../map/framing";
import { serveWeatherIcons } from "../map/weatherIcons";
import { openingOptions, resetMove } from "../map/openingView";
import { attachMap } from "../map/zoom";
import { usePointForecast, type Pick } from "../state/pointForecast";
import { useViewer } from "../state/store";
import { useLayout } from "../ui/layout";
import { useSheet } from "../ui/sheet";
import PointPopup from "./PointPopup.vue";

setWorkerUrl(workerUrl);

const LAYER_ID = "forecast-raster";
const WIND_LAYER_ID = "forecast-wind";
const ISOBAR_LAYER_ID = "forecast-isobars";
const HIGH_LOW_LAYER_ID = "forecast-high-low";

/**
 * How the trails look where the user has no say: white over the raster, so a
 * direction reads at a glance without hiding the colours underneath. Speed,
 * width, life and density are the user's, from the toolbar's wind dropup
 * (`state/windSettings.ts`); `speedFactor` is applied relative to the zoom, so
 * one value reads the same whether the view is a continent or a country.
 */
const WIND = {
  color: [255, 255, 255, 230] as [number, number, number, number],
  opacity: 0.85,
};

/**
 * Isobars as hairlines, every one the same width, each in the colour of its
 * own pressure (`map/isobars.ts`).
 *
 * Uniform on purpose. The layer can mark every nth line "major", but only by
 * drawing every *other* line at half the width and half the alpha, which made
 * the minor lines vanish among the trails; with `majorInterval` equal to the
 * interval, no line is minor. The interval is the operator's, per source.
 */
const ISOBARS = {
  width: 1.5,
};

/**
 * Highs and lows: larger than the layer's default, each in its isobars' colour
 * (the `palette` is set per texture, below), with a thin black stroke so the
 * pastel text holds up over trails and a light raster. The layer draws the
 * letter at 1.2× `textSize` and the value at `textSize`; that ratio is not a
 * prop.
 *
 * deck.gl measures an SDF stroke in its 64 px font atlas, which pads each glyph
 * by 4 px: an outline of 4 against the atlas's radius of 12 fills that pad,
 * about 1 px on screen at this size, and that is as thick as the defaults go.
 */
const HIGH_LOW = {
  textSize: 16,
  textOutlineWidth: 4,
  textOutlineColor: [0, 0, 0, 255] as [number, number, number, number],
};

const props = withDefaults(
  defineProps<{
    config: ViewerConfig;
    /** How much of the map's bottom edge something covers — the meteogram — in px. */
    bottomInset?: number;
  }>(),
  { bottomInset: 0 },
);
const emit = defineEmits<{
  /** Every texture of the current step has settled — the frame is as drawn as it will get. */
  frameReady: [ready: boolean];
  rasterError: [message: string | null];
  windError: [message: string | null];
  pressureError: [message: string | null];
  areasError: [message: string | null];
}>();

const viewer = useViewer();
const { layout, phone } = useLayout();
const sheet = useSheet();
const container = ref<HTMLDivElement | null>(null);
/** The view the particle budget is sized against; null until the map has laid out. */
const viewport = ref<Bounds | null>(null);
let map: maplibregl.Map | null = null;
let overlay: MapLibreOverlay | null = null;

/**
 * One texture under one URL: what is drawn, what it is a frame *of*, whether a
 * newer frame is in flight, and the last failure.
 */
interface Slot<Shows = Frame> {
  texture: Ref<Texture | null>;
  /** What the drawn texture is a frame of, as `follow` was told when it landed. */
  shows: Ref<Shows | null>;
  pending: Ref<boolean>;
  error: Ref<string | null>;
}

function newSlot<Shows = Frame>(shows: Ref<Shows | null> = shallowRef(null)): Slot<Shows> {
  return { texture: shallowRef(null), shows, pending: ref(false), error: ref(null) };
}

// The raster's frame is the store's, so the legend reads the same one.
const raster = newSlot(viewer.frame);
const wind = newSlot();
/**
 * The pressure variable's texture, which both isobars and highs/lows draw
 * from, and the overlay it was fetched for: its interval and `to_hpa` are in
 * that texture's unit, so they travel with it rather than being read off the
 * selection, which may already name another model's.
 */
const pressure = newSlot<PressureOverlay>();

function windLayers() {
  const current = wind.texture.value;
  if (!current) return [];
  const settings = viewer.state.wind;
  return [
    new ParticleLayer({
      id: WIND_LAYER_ID,
      beforeId: DATA_ANCHOR_ID,
      image: current.image,
      // The texture's own extent, which is the WRF domain for a regional model
      // and the world for IFS: the layer freezes every particle outside it.
      bounds: current.bounds,
      imageType: ImageType.VECTOR,
      // One range for both bands, as the pair was encoded over (core's #593):
      // R unscales to u and G to v, so the integrated direction is the source's.
      imageUnscale: current.unscale,
      numParticles: particleCount(current.bounds, viewport.value, settings.density),
      maxAge: settings.life,
      speedFactor: settings.speed,
      width: settings.width,
      color: WIND.color,
      opacity: WIND.opacity,
      animate: true,
    }),
  ];
}

/**
 * The pressure overlay, split around the wind: isobars go under the trails,
 * so lines and particles do not tangle, and the H/L labels go over them, so
 * no trail hides a centre. Both draw from one smoothed field, so every centre
 * sits inside the lines around it.
 */
function pressureLayers() {
  const current = pressure.texture.value;
  const overlay = pressure.shows.value;
  if (!current || !overlay) return { isobars: [], highLow: [] };
  // Contours and highs/lows read values, not colours, and take only a linear
  // unscale: a pressure texture encoded through any other curve would put
  // every isobar at the wrong pressure, so it is not drawn rather than drawn
  // wrong. Pressure is linear in practice; this keeps that assumption in sight.
  if (current.curve !== "linear") {
    warnOnce(current, `pressure overlay not drawn: its texture is encoded through a ${current.curve} curve, and isobars need a linear one`);
    return { isobars: [], highLow: [] };
  }
  const settings = viewer.state.pressure;
  const common = {
    beforeId: DATA_ANCHOR_ID,
    image: current.image,
    bounds: current.bounds,
    imageUnscale: current.unscale,
    imageSmoothing: pressureSmoothing(current.bounds, current.image.height),
    pickable: false,
  };
  return {
    isobars: settings.isobars
      ? [
          new ContourLayer({
            ...common,
            id: ISOBAR_LAYER_ID,
            interval: overlay.interval,
            majorInterval: overlay.interval,
            palette: isobarPalette(overlay.to_hpa),
            width: ISOBARS.width,
          }),
        ]
      : [],
    highLow: settings.highLow
      ? [
          new HighLowLayer({
            ...common,
            id: HIGH_LOW_LAYER_ID,
            radius: highLowRadiusKm(current.bounds),
            textFormatFunction: (value: number) => pressureLabel(value, overlay.to_hpa),
            palette: isobarPalette(overlay.to_hpa, 255),
            ...HIGH_LOW,
          }),
        ]
      : [],
  };
}

/** Textures already warned about, so a repaint does not repeat the warning. */
const warned = new WeakSet<Texture>();

function warnOnce(texture: Texture, message: string) {
  if (warned.has(texture)) return;
  warned.add(texture);
  console.warn(message);
}

/**
 * The scalar raster is coloured as core colours it (wmo-raf/georiva #785):
 * each code looked up in the default style's 256-entry colour table, the one
 * Titiler colours tiles with, under an identity unscale. Never the stops over
 * the value range — that read a `sqrt` or `log` texture as linear and drew a
 * transparent under or over in its end colour. `LINEAR` because the layer's
 * default, `CUBIC`, overshoots between neighbouring codes: it would soften a
 * stepped style's edges and bleed a transparent end into the field beside it.
 */
function layers() {
  const current = raster.texture.value;
  const table = viewer.shownParameter.value?.["x-georiva"].colour_table;
  const { isobars, highLow } = pressureLayers();
  if (!current || !table) return [...isobars, ...windLayers(), ...highLow];
  return [
    new RasterLayer({
      id: LAYER_ID,
      beforeId: DATA_ANCHOR_ID,
      image: current.image,
      bounds: current.bounds,
      imageUnscale: LAYER_UNSCALE,
      imageInterpolation: ImageInterpolation.LINEAR,
      imageSmoothing: 0,
      palette: layerPalette(table),
      opacity: viewer.layerDrawn.value ? viewer.state.layerOpacity : 0,
      pickable: false,
    }),
    ...isobars,
    ...windLayers(),
    ...highLow,
  ];
}

function repaint() {
  overlay?.setProps({ layers: layers() });
}

/**
 * Keep `into` on whatever `url` currently names.
 *
 * A later step supersedes an earlier load in flight: the URL is compared after
 * the await, and a stale answer — or a stale failure — is dropped rather than
 * drawn. An empty URL clears the slot, which is how the wind toggle and a
 * model without a wind binding both take the particles off the map.
 */
function follow<Shows>(url: ComputedRef<string | null>, into: Slot<Shows>, shows: () => Shows | null = () => null) {
  watch(
    url,
    async (next) => {
      if (!next) {
        into.texture.value = null;
        into.shows.value = null;
        into.error.value = null;
        into.pending.value = false;
        repaint();
        return;
      }
      into.pending.value = true;
      try {
        const loaded = await loadTexture(next);
        if (url.value !== next) return;
        into.texture.value = loaded;
        // Read on landing: the URL is unchanged, so the selection still names
        // this texture's variable, and its parameter is the one it is drawn with.
        into.shows.value = shows();
        into.error.value = null;
      } catch (error) {
        if (url.value !== next) return;
        into.error.value = String(error);
      }
      into.pending.value = false;
      repaint();
    },
    { immediate: true },
  );
}

const selectedScalar = viewer.selectedScalar;

follow(viewer.textureUrl, raster, () =>
  selectedScalar.value ? { of: selectedScalar.value, parameter: viewer.parameter.value } : null,
);
follow(viewer.windTextureUrl, wind);
follow(viewer.pressureTextureUrl, pressure, () => viewer.pressureToDraw.value);

const EMPTY = { type: "FeatureCollection" as const, features: [] };

/** A level's colour: its product's, which the document does not hold. */
const shadeOf = (feature: GeoJSON.Feature) =>
  viewer.areaLevels.value.find((l) => l.level === feature.properties?.level)?.shade ?? "#fbbf24";

/** The areas on the map, each feature with its shade; empty when there are none. */
const areas = shallowRef<GeoJSON.FeatureCollection>(EMPTY);
const areasPending = ref(false);
const areasError = ref<string | null>(null);
/** The document `areas` came from: every step of one day is the same one. */
let areasFrom: string | null = null;

function drawAreas() {
  map?.getSource<GeoJSONSource>(AREAS_SOURCE_ID)?.setData(areas.value);
}

/** Hide the levels switched off. A level holds the ones beyond it, so any of them stands alone. */
function filterAreas() {
  if (!map) return;
  const off = viewer.areaLevels.value.filter((l) => !l.on).map((l) => l.level);
  const shown = ["!", ["in", ["get", "level"], ["literal", off]]] as FilterSpecification;
  for (const id of AREAS_LAYER_IDS) if (map.getLayer(id)) map.setFilter(id, shown);
}

watch(
  viewer.areasUrl,
  async (next) => {
    areasError.value = null;
    if (!next || next !== areasFrom) {
      // Another day's areas, or another run's, are not this step's: gone at once, not held like a texture.
      areas.value = EMPTY;
      areasFrom = null;
      drawAreas();
    }
    areasPending.value = !!next && next !== areasFrom;
    if (!next || !areasPending.value) return;
    try {
      const loaded = await loadShapes(next);
      if (viewer.areasUrl.value !== next) return;
      areas.value = {
        ...loaded,
        features: loaded.features.map((f) => ({ ...f, properties: { ...f.properties, shade: shadeOf(f) } })),
      };
      areasFrom = next;
      drawAreas();
    } catch (error) {
      if (viewer.areasUrl.value !== next) return;
      areasError.value = String(error);
    }
    areasPending.value = false;
  },
  { immediate: true },
);
watch(viewer.areaLevels, filterAreas);

function fillAreas() {
  if (map?.getLayer(AREAS_LAYER_IDS[0])) map.setPaintProperty(AREAS_LAYER_IDS[0], "fill-opacity", viewer.state.areas.fill);
}

watch(() => viewer.state.areas.fill, fillAreas);
watch([viewer.layerDrawn, () => viewer.state.layerOpacity], repaint);
watch(areasError, (message) => emit("areasError", message), { immediate: true });

// Pressure is gated like wind: while it is switched on, playback waits for the
// isobars, so they are never a step behind the field under them. Switched off,
// its URL is null and the slot is never pending.
const ready = computed(
  () =>
    !raster.pending.value &&
    !wind.pending.value &&
    !pressure.pending.value &&
    !viewer.areasLoading.value &&
    !areasPending.value,
);
watch(ready, (value) => emit("frameReady", value), { immediate: true });
// A core too old to describe how it renders is said once, in place of the
// raster, rather than drawn some other way (wmo-raf/georiva-forecast-viewer#34).
const rasterProblem = computed(() => raster.error.value ?? renderContractGap(viewer.parameter.value));
watch(rasterProblem, (message) => emit("rasterError", message), { immediate: true });
watch(wind.error, (message) => emit("windError", message), { immediate: true });
watch(pressure.error, (message) => emit("pressureError", message), { immediate: true });

/**
 * A frame is on its way: a texture in flight, or — on a switch to another
 * model — the runs and description that must land before its URL exists, a
 * wait `ready` cannot see since no texture is pending yet.
 */
const busy = computed(() => !ready.value || viewer.loading.value);
const showBusy = delayed(busy, 300);

watch(() => viewer.shownParameter.value, repaint);
// Turning pressure on from off reaches the map through its texture's URL; a
// switch between isobars and H/L with the texture already here only restyles it.
watch(() => [viewer.state.pressure.isobars, viewer.state.pressure.highLow], repaint);
// `on` reaches the map through the wind texture's URL; the rest only restyle it.
watch(
  () => [viewer.state.wind.speed, viewer.state.wind.width, viewer.state.wind.life, viewer.state.wind.density],
  repaint,
);

const point = usePointForecast();
let pin: maplibregl.Marker | null = null;
let popup: maplibregl.Popup | null = null;
/** The popup is being closed by the viewer, not by the user. */
let closingPopup = false;
/** Where `PointPopup` is rendered: the map popup's content, made once. */
const popupContent = shallowRef<HTMLElement | null>(null);

/** Room left between the pin's centre and the meteogram's top edge, in px: its widest ring and a little more. */
const PIN_MARGIN = 32;

/**
 * The pin: a dot centred on the point, with two rings spreading out of it
 * half a beat apart (`.pulse-pin` in style.css). Clicks pass through it to
 * the map, so the town under it can still be picked.
 */
function pulsingDot(): HTMLElement {
  const el = document.createElement("div");
  el.className = "pulse-pin";
  el.setAttribute("aria-hidden", "true");
  for (const part of ["pulse-pin__ring", "pulse-pin__ring pulse-pin__ring--late", "pulse-pin__dot"]) {
    const span = document.createElement("span");
    span.className = part;
    el.append(span);
  }
  return el;
}

/** A town when the click lands on one's symbol, else the clicked point. */
function pickAt(event: MapMouseEvent): Pick | null {
  if (!map) return null;
  const [town] = map.getLayer(WEATHER_SYMBOLS_LAYER_ID)
    ? map.queryRenderedFeatures(event.point, { layers: [WEATHER_SYMBOLS_LAYER_ID] })
    : [];
  if (town?.geometry.type === "Point") {
    const [lon, lat] = town.geometry.coordinates;
    const name = town.properties?.name;
    return { lon, lat, name: typeof name === "string" && name ? name : null };
  }
  const { lng, lat } = event.lngLat.wrap();
  return { lon: lng, lat, name: null };
}

function onClick(event: MapMouseEvent) {
  // A tap that closes a phone's sheet asks for nothing else.
  if (sheet.close()) return;
  const model = viewer.symbolsModel.value;
  if (!viewer.weather.value || !model) return;
  const place = pickAt(event);
  if (place) point.pick(model, viewer.symbolsBbox.value, place);
}

/** Pan the least that puts the pin above whatever covers the map's bottom. */
function keepPinClear() {
  const where = point.state.pin;
  if (!map || !where || props.bottomInset <= 0) return;
  const clearBelow = map.getContainer().clientHeight - props.bottomInset - PIN_MARGIN;
  const { y } = map.project([where.lon, where.lat]);
  if (y > clearBelow) map.panBy([0, y - clearBelow], { duration: reducedMotion() ? 0 : 300 });
}

function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

watch(
  () => point.state.pin,
  (where) => {
    if (!map) return;
    if (!where) {
      pin?.remove();
      pin = null;
      return;
    }
    pin ??= new maplibregl.Marker({ element: pulsingDot(), anchor: "center" });
    pin.setLngLat([where.lon, where.lat]).addTo(map);
    keepPinClear();
  },
);

watch(
  () => [point.state.pin, point.popupOpen.value] as const,
  ([where, open]) => {
    if (!map || !popup) return;
    if (where && open) {
      // Moved, not re-added: MapLibre's `addTo` removes an open popup first,
      // and that `close` would read as the user dismissing it.
      popup.setLngLat([where.lon, where.lat]);
      if (!popup.isOpen()) popup.addTo(map);
    } else if (popup.isOpen()) {
      closingPopup = true;
      popup.remove();
      closingPopup = false;
    }
  },
);

watch(() => props.bottomInset, keepPinClear);

/**
 * On a phone the popup stands on a fixed side of its pin — over it held
 * upright, beside it held sideways — and the map pans until it is clear of the
 * chrome: there is not the room for MapLibre to choose a side that is.
 */
function placePopup() {
  if (!popup) return;
  popup.options.anchor = layout.value === "upright" ? "bottom" : layout.value === "sideways" ? "left" : undefined;
  if (popup.isOpen()) popup.setOffset(popup.options.offset);
}

async function keepPopupClear() {
  // Its content is rendered by Vue, and grows as the forecast lands.
  await nextTick();
  const element = popup?.getElement();
  if (!map || !container.value || !phone.value || !popup?.isOpen() || !element) return;
  const page = container.value.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  const chrome = chromePadding();
  // Held sideways the choices are only in the left-hand corner, and the height is needed.
  const top = layout.value === "sideways" ? 8 : chrome.top;
  const [x, y] = panIntoView(
    { left: box.left - page.left, top: box.top - page.top, right: box.right - page.left, bottom: box.bottom - page.top },
    { left: chrome.left, top, right: page.width - chrome.right, bottom: page.height - chrome.bottom },
  );
  if (x || y) map.panBy([x, y], { duration: reducedMotion() ? 0 : 300 });
}

watch(() => [point.state.pin, point.popupOpen.value, point.state.status], keepPopupClear, { flush: "post" });
watch(layout, () => {
  placePopup();
  void keepPopupClear();
});

/** The place classes the label layers draw, as a filter on the basemap's own tiles. */
const VALUED_PLACES = ["match", ["get", "class"], VALUED_CLASSES, true, false] as FilterSpecification;

/**
 * The value of the scalar on screen at a place, or null where it has none —
 * and no reader at all while the frame on screen is not the selected source's
 * variable: a quantity switch keeps the old frame up until the new one lands,
 * and its numbers must not sit under the new legend meanwhile. The names and
 * the hover readout both read through it.
 */
const scalarValueAt = computed(() => {
  const texture = raster.texture.value;
  // A layer taken off the map has no values on it either.
  if (!viewer.layerDrawn.value || !texture || raster.shows.value?.of !== selectedScalar.value) return null;
  // Decoded through the curve of the description the texture landed with.
  const encoding = raster.shows.value?.parameter?.["x-georiva"].encoding;
  return (lon: number, lat: number) => readScalar(texture, lon, lat, encoding);
});

/**
 * The mouse over the map, in the map's pixels; null when it is elsewhere, is
 * not a mouse, or is dragging the map. Panels over the map take the pointer,
 * so the map sees it leave.
 */
const hoverAt = shallowRef<{ x: number; y: number } | null>(null);
const dragging = ref(false);
/** Bumped as the camera moves, so a still mouse reads the place now under it. */
const cameraMoved = ref(0);

function onPointerMove(event: PointerEvent) {
  if (!hovers(event) || !container.value) {
    hoverAt.value = null;
    return;
  }
  const box = container.value.getBoundingClientRect();
  hoverAt.value = { x: event.clientX - box.left, y: event.clientY - box.top };
}

function onPointerLeave() {
  hoverAt.value = null;
}

/**
 * The hover readout: the active layer's value under a still or moving mouse,
 * read off the frame on screen, so it follows the step, the layer and the
 * model as they change. Never in Weather, which has no layer value to read.
 */
const hoverReadout = computed(() => {
  void cameraMoved.value;
  const at = hoverAt.value;
  const valueAt = scalarValueAt.value;
  if (!map || !at || dragging.value || viewer.weather.value || !valueAt) return null;
  const { lng, lat } = map.unproject([at.x, at.y]);
  const unit = raster.shows.value?.parameter?.unit?.symbol ?? "";
  const text = readout(valueAt(lng, lat), viewer.quantity.value?.decimals ?? 0, unit);
  return text ? { ...at, ...text } : null;
});

let placesQueued = false;

/**
 * Refill the names from the place features loaded now and the frame on screen.
 *
 * At most once per animation frame: tile arrivals come in bursts, and a burst
 * is one refill. The places are whatever tiles are loaded, so a pan fills in as
 * its tiles arrive rather than waiting for the gesture to end.
 */
function refreshPlaces() {
  if (placesQueued || !map) return;
  placesQueued = true;
  requestAnimationFrame(() => {
    placesQueued = false;
    const target = map?.getSource<GeoJSONSource>(PLACES_SOURCE_ID);
    if (!map || !target) return;
    const spoken = spokenFor(viewer.symbolsToDraw.value);
    const features = map
      .querySourceFeatures("openmaptiles", { sourceLayer: "place", filter: VALUED_PLACES })
      .filter((place) => place.geometry.type !== "Point" || !spoken(...(place.geometry.coordinates as [number, number])));
    const valueAt = scalarValueAt.value ?? (() => null);
    target.setData(placesWithValues(features, valueAt, viewer.quantity.value?.decimals ?? 0));
  });
}

watch([scalarValueAt, () => viewer.quantity.value?.decimals], refreshPlaces);

/**
 * Put the step's symbols on the map, or take them off. The layer is hidden
 * outside Weather rather than merely emptied, so its source — and the icons'
 * credit with it — leaves the attribution too.
 */
function drawSymbols() {
  if (!map?.getLayer(WEATHER_SYMBOLS_LAYER_ID)) return;
  map.getSource<GeoJSONSource>(WEATHER_SYMBOLS_SOURCE_ID)?.setData(viewer.symbolsToDraw.value ?? EMPTY);
  map.setLayoutProperty(WEATHER_SYMBOLS_LAYER_ID, "visibility", viewer.weather.value ? "visible" : "none");
}

// The names follow too: the basemap's own give way only where a town is drawn.
watch([viewer.symbolsToDraw, viewer.weather], () => {
  drawSymbols();
  refreshPlaces();
});

/**
 * Recolour the live map for another basemap (`restyle`): the same changes the
 * style was built with, so nothing — deck's layers, the names' data, the
 * symbols — is rebuilt. A layer the style lacks (the shadow, when off) is skipped.
 */
function applyBasemap() {
  if (!map) return;
  for (const change of restyle(viewer.basemap.value)) {
    if (!map.getLayer(change.layer)) continue;
    if ("filter" in change) map.setFilter(change.layer, change.filter);
    else if ("paint" in change) {
      map.setPaintProperty(
        change.layer,
        change.paint as Parameters<typeof map.setPaintProperty>[1],
        change.value as Parameters<typeof map.setPaintProperty>[2],
      );
    } else {
      // An unset layout property is its default; for visibility, that is shown.
      const value = change.value ?? (change.layout === "visibility" ? "visible" : undefined);
      map.setLayoutProperty(
        change.layer,
        change.layout as Parameters<typeof map.setLayoutProperty>[1],
        value as Parameters<typeof map.setLayoutProperty>[2],
      );
    }
  }
}

watch(viewer.basemap, applyBasemap);

/**
 * Framing a switch (`map/framing.ts`): a request when the store counts one, a
 * move — or none — once the new model's bounds are here, withdrawn if the user
 * moves the map first.
 */
const framer = new Framer();

function viewExtent(): Extent | null {
  if (!map) return null;
  const b = map.getBounds();
  return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
}

/** The room the chrome leaves for a fitted box, as the page is laid out now. */
function chromePadding() {
  const rail = document.getElementById("layers-menu");
  return fitPadding({
    layout: layout.value,
    railOpen: !!rail && rail.offsetParent !== null,
  });
}

function prefersLessMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function frame() {
  const bounds = viewer.frameBounds.value;
  const view = viewExtent();
  if (!map || !bounds || !view) return;
  const target = framer.arrived(view, bounds);
  if (!target) return;
  map.fitBounds(
    [
      [target[0], target[1]],
      [target[2], target[3]],
    ],
    {
      padding: chromePadding(),
      maxZoom: FIT_MAX_ZOOM,
      duration: prefersLessMotion() ? 0 : FIT_DURATION_MS,
    },
  );
}

/**
 * The toolbar's reset: back to the opening view. Said to be the user's, like
 * the zoom buttons, so a framing still pending gives way to it.
 */
function resetView() {
  if (!map) return;
  const move = resetMove(props.config.default_view, chromePadding(), prefersLessMotion());
  if ("fit" in move) map.fitBounds(move.fit, move.options, { byUser: true });
  else map.easeTo(move.ease, { byUser: true });
}

watch(viewer.frameRequests, () => {
  framer.request();
  // Entering Weather on a model whose area is already loaded frames at once.
  frame();
});
watch(viewer.frameBounds, frame);

/**
 * On a phone the map's credit starts as its ⓘ button alone, a tap from the
 * whole of it. MapLibre opens a compact credit itself, once, when the first
 * source with one arrives; this closes it then, and leaves it to the visitor.
 */
let creditWatch: MutationObserver | null = null;

function startCreditClosed(root: HTMLElement) {
  const credit = root.querySelector(".maplibregl-ctrl-attrib");
  if (!phone.value || !credit) return;
  creditWatch = new MutationObserver(() => {
    if (!credit.classList.contains("maplibregl-compact-show")) return;
    creditWatch?.disconnect();
    credit.classList.remove("maplibregl-compact-show");
  });
  creditWatch.observe(credit, { attributes: true, attributeFilter: ["class"] });
}

function readViewport() {
  if (!map) return;
  const bounds = map.getBounds();
  viewport.value = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
}

onMounted(() => {
  if (!container.value) return;
  map = new maplibregl.Map({
    container: container.value,
    // The shadow is in the style only if this organisation switched it on and
    // the server it came from has the tiles; the catalogue answers both as one.
    style: viewerBasemap({ shoreShadow: props.config.shore_shadow, basemap: viewer.basemap.value }),
    // At once: a box is fitted clear of the chrome as the page is laid out now.
    ...openingOptions(props.config.default_view, chromePadding()),
    attributionControl: { compact: true },
  });
  startCreditClosed(container.value);
  // No NavigationControl: zoom lives in the toolbar, which drives this map
  // through `map/zoom.ts`.
  attachMap(map, resetView);
  serveWeatherIcons(map, drawSymbols);
  map.on("click", onClick);
  container.value.addEventListener("pointermove", onPointerMove);
  container.value.addEventListener("pointerleave", onPointerLeave);
  map.on("dragstart", () => (dragging.value = true));
  map.on("dragend", () => (dragging.value = false));
  map.on("move", () => cameraMoved.value++);
  // A town's symbol says it can be clicked; anywhere else in Weather can be too,
  // but the map keeps its own grab cursor there, for panning.
  map.on("mouseenter", WEATHER_SYMBOLS_LAYER_ID, () => (map!.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", WEATHER_SYMBOLS_LAYER_ID, () => (map!.getCanvas().style.cursor = ""));
  const content = document.createElement("div");
  popup = new maplibregl.Popup({
    closeButton: true,
    // A click elsewhere is the next pick, which moves this popup rather than closing it.
    closeOnClick: false,
    maxWidth: "280px",
    className: "pointpop-frame",
    // Clear of the dot, whichever side the popup opens on.
    offset: 12,
  }).setDOMContent(content);
  placePopup();
  // Its ✕, or Escape: the pin goes with it. A no-op once the meteogram is on.
  popup.on("close", () => {
    if (!closingPopup) point.dismiss();
  });
  popupContent.value = content;
  // A gesture carries its DOM event; the toolbar's zoom says `byUser`. Our own
  // framing carries neither, so it never cancels itself.
  map.on("movestart", (event) => {
    if (event.originalEvent || (event as { byUser?: boolean }).byUser) framer.userMoved();
  });
  // On `moveend`, not `move`: the budget only moves in powers of two, and
  // resizing it mid-gesture would restart every trail (see `map/particles.ts`).
  map.on("moveend", () => {
    readViewport();
    repaint();
    refreshPlaces();
  });
  map.on("sourcedata", (event) => {
    if (event.sourceId === "openmaptiles" && event.isSourceLoaded) refreshPlaces();
  });
  map.once("load", () => {
    readViewport();
    overlay = new MapLibreOverlay({ interleaved: true, layers: layers() });
    map!.addControl(overlay);
    refreshPlaces();
    drawSymbols();
    filterAreas();
    fillAreas();
    drawAreas();
  });
});

onBeforeUnmount(() => {
  creditWatch?.disconnect();
  attachMap(null);
  raster.shows.value = null;
  pin?.remove();
  popup?.remove();
  pin = null;
  popup = null;
  map?.remove();
  map = null;
  overlay = null;
});
</script>

<template>
  <div ref="container" class="map"></div>
  <div v-if="showBusy" class="map-busy" role="progressbar" aria-label="Loading the map"></div>
  <!-- Decoration for the mouse: the same numbers are under the town names. -->
  <div
    v-if="hoverReadout"
    class="readout"
    aria-hidden="true"
    :style="{ transform: `translate(${hoverReadout.x}px, ${hoverReadout.y}px)` }"
  >
    <span class="readout__value">{{ hoverReadout.value }}</span>
    <span v-if="hoverReadout.unit" class="readout__unit">{{ hoverReadout.unit }}</span>
  </div>
  <Teleport v-if="popupContent" :to="popupContent">
    <PointPopup />
  </Teleport>
</template>
