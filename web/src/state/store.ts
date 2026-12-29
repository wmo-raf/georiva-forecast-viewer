/**
 * The viewer's state, as one composable the components share.
 *
 * Loading order follows the user's choices: the catalogue once, then for the
 * selected source its runs and EDR description, then the texture of the
 * current step. The rules live in `selection.ts` and `timeline.ts`; this file
 * only sequences the loads and keeps the latest answer.
 */

import { computed, reactive, ref, shallowRef, watch } from "vue";
import { encodedPreviewUrl, runShapesUrl, vectorPreviewUrl } from "../api/addresses";
import { loadCatalogue, loadEdr, loadPlaces, loadRuns, loadRunShapes } from "../api/client";
import type { Catalogue, EdrCollection, EdrParameter, PlacesMatrix, Quantity, Run, RunShapes, RunsResponse, Source } from "../api/types";
import { extentOf, type Extent } from "../map/framing";
import { symbolsAt } from "../map/symbols";
import {
  type AreasSettings,
  chosenSet,
  levelsOf,
  loadAreasSettings,
  mayStillCome,
  offersAreas,
  periodText,
  saveAreasSettings,
  setKey,
  shapesAt,
  switchLevel,
} from "./areas";
import { loadLayerOpacity, sanitizeLayerOpacity, saveLayerOpacity } from "./layerOpacity";
import { drawnParameter, type Frame } from "./drawn";
import { selectQuantity, selectSource, sourceOf, type Selection } from "./selection";
import { isStale, openingStep } from "./now";
import { buildTimeline, dataVersion, overlayTime, pairSteps, type Timeline, type TimelineRun } from "./timeline";
import { isWeather, nearestStep, openingSelection, railView } from "./weather";
import {
  loadPressureSettings,
  pressureWanted,
  savePressureSettings,
  type PressureSettings,
} from "./pressureSettings";
import {
  changeWind,
  DEFAULT_WIND,
  loadWindSettings,
  visitWind,
  rememberedWind,
  saveWindSettings,
  type WindSettings,
} from "./windSettings";
import {
  type DeepLink,
  linkedMoment,
  linkedSelection,
  NO_LINK,
  pageDeepLink,
  selectionMissed,
  weatherMissed,
  writePageDeepLink,
} from "./deepLink";
import { type Missed, noticeText } from "./linkNotice";
import type { BasemapName } from "../map/basemap";
import { basemapFor, loadBasemaps, saveBasemaps, type BasemapChoice } from "./basemapChoice";
import { browserZone } from "./clock";
import { loadTimeMode, saveTimeMode, zoneOf, type TimeMode } from "./timeSettings";

export type Status = "loading" | "ready" | "empty" | "error";

interface State {
  /** The catalogue load: the map exists once this is `ready` or `empty`. */
  status: Status;
  error: string | null;
  /** A failed runs/EDR load for the selected source; the map stays up. */
  sourceError: string | null;
  catalogue: Catalogue | null;
  selection: Selection | null;
  /** The layer (model and variable) the timeline below describes; stale while a switch loads. */
  timelineFor: string | null;
  timeline: Timeline | null;
  /** The model the EDR description below describes. */
  edrFor: string | null;
  edr: EdrCollection | null;
  step: number;
  playing: boolean;
  /**
   * How the wind is drawn, from the toolbar's dropup and remembered between
   * visits. `on` is drawn only when the selected source has a wind binding.
   */
  wind: WindSettings;
  /**
   * Which parts of the pressure overlay are drawn, from the toolbar's dropup
   * and remembered between visits. Drawn only when the selected source has a
   * pressure binding.
   */
  pressure: PressureSettings;
  /** Areas: switched on or not, which set, and the levels off, from the Overlays control and remembered. */
  areas: AreasSettings;
  /** How opaque the selected quantity is drawn, from the fader under the layers and remembered. */
  layerOpacity: number;
  /** The layer is drawn under the areas made from it. Never remembered, and on again without them. */
  layerBeneath: boolean;
  /** The basemap each kind of layer shows, from the toolbar and remembered (`basemapChoice.ts`). */
  basemaps: BasemapChoice;
  /** Which clock valid times are shown on, from the settings panel and remembered (`timeSettings.ts`). */
  timeMode: TimeMode;
  /** In the Weather layer: the selected source's symbols model's town forecasts, once loaded. */
  symbolsMatrix: PlacesMatrix | null;
  symbolsLoading: boolean;
  symbolsFailed: boolean;
  /** Models are being compared (`compareStore.ts`): the address is the comparison's to write. */
  comparing: boolean;
  /** What the address asked for that the viewer could not open as asked, until the notice is dismissed (#958). */
  linkMissed: Missed | null;
}

/** Where a link asked the viewer to open: read once, on load; the view is written back as it changes. */
const link = pageDeepLink();

/**
 * The link, while the run and step it names (core #958) wait for the first
 * layer it opened on; that layer takes it, whatever becomes of its load.
 * Null when the link opened nowhere of its own, or named no time.
 */
let linkedTime: DeepLink | null = null;

/**
 * A link asking for wind turns it on for this visit, never in what is
 * remembered (#55): the visitor's own `on` is kept beside the settings on
 * screen, and only a change they make moves it.
 */
const openedWind = visitWind(loadWindSettings(), link.wind);
let ownWindOn = openedWind.ownOn;

const state = reactive<State>({
  status: "loading",
  error: null,
  sourceError: null,
  catalogue: null,
  selection: null,
  timelineFor: null,
  timeline: null,
  edrFor: null,
  edr: null,
  step: 0,
  playing: false,
  wind: openedWind.shown,
  pressure: loadPressureSettings(),
  areas: loadAreasSettings(),
  layerOpacity: loadLayerOpacity(),
  layerBeneath: true,
  basemaps: loadBasemaps(),
  timeMode: loadTimeMode(),
  symbolsMatrix: null,
  symbolsLoading: false,
  symbolsFailed: false,
  comparing: false,
  linkMissed: null,
});

watch(
  () => ({ ...state.pressure }),
  (settings) => savePressureSettings(settings),
);

watch(
  () => state.areas,
  (settings) => saveAreasSettings(settings),
  { deep: true },
);

watch(
  () => state.layerOpacity,
  (opacity) => saveLayerOpacity(opacity),
);

watch(
  () => ({ ...state.basemaps }),
  (choice) => saveBasemaps(choice),
);

watch(
  () => state.timeMode,
  (mode) => saveTimeMode(mode),
);

/** The visitor's own zone, read once: it does not change under an open page often enough to watch for. */
const localZone = browserZone();

/** The IANA zone every valid time on screen is read in. */
const zone = computed(() => zoneOf(state.timeMode, localZone));

/**
 * The clock, read again every minute: what the strip marks as past, and where
 * its now marker stands, keep up with it. The step on screen never does — a run
 * opens at now (`openingStep`), and stays where it was opened.
 */
const now = ref(new Date());
if (typeof window !== "undefined") window.setInterval(() => (now.value = new Date()), 60_000);


/** One source's model across the catalogue: a quantity switch to the same collection keeps its EDR description. */
const keyOf = (source: Source) => `${source.catalog}/${source.collection}`;

/** One variable of a model: what a runs answer, and a layer's timeline, are for. */
const variableKey = (source: Source, variable: string) => `${keyOf(source)}/${variable}`;

/** The layer a source draws: its scalar variable. Null for a Weather source, which draws none. */
const layerKey = (source: Source) => (source.variable ? variableKey(source, source.variable) : null);

/**
 * What the rail offers and the selection rules run over: the Weather layer
 * first when a source can draw it, then the scalar quantities — each drawn as
 * the raster, with wind and the pressure overlay over it (`state/weather.ts`).
 */
const scalarView = computed<Catalogue | null>(() => (state.catalogue ? railView(state.catalogue) : null));

const scalarQuantities = computed(() => scalarView.value?.quantities ?? []);

/** The scalar quantity on the map. */
const quantity = computed<Quantity | undefined>(() =>
  state.selection ? scalarQuantities.value.find((q) => q.slug === state.selection?.quantity) : undefined,
);

const source = computed<Source | undefined>(() =>
  scalarView.value && state.selection ? sourceOf(scalarView.value, state.selection) : undefined,
);

/** The Weather layer is on the map: symbols, and nothing else. */
const weather = computed(() => isWeather(state.selection?.quantity));

/** The basemap under the layer on screen: Weather's choice or the rasters'. */
const basemap = computed<BasemapName>(() => basemapFor(state.basemaps, weather.value));

/** The selected source's wind binding, if the catalogue has a vector quantity bound to it. None in Weather. */
const windBinding = computed<Source | null>(() => {
  const slug = state.selection?.source;
  if (!slug || !state.catalogue || weather.value) return null;
  for (const quantity of state.catalogue.quantities) {
    if (quantity.kind !== "vector") continue;
    const bound = quantity.sources.find((s) => s.slug === slug);
    if (bound) return bound;
  }
  return null;
});

/** The wind binding the map should draw: the toggle is on and the source has one. Null otherwise. */
const windToDraw = computed<Source | null>(() => (state.wind.on ? windBinding.value : null));

/**
 * The selected source's pressure overlay, if the organisation named one and
 * this source binds it. Every listing of a source carries it, so the selected
 * scalar's listing is enough.
 */
const pressureOverlay = computed(() => (weather.value ? null : (source.value?.pressure ?? null)));

/** The overlay the map should fetch: something is switched on and the source has one. Null otherwise. */
const pressureToDraw = computed(() => (pressureWanted(state.pressure) ? pressureOverlay.value : null));

/** The Forti model the selected Weather source's symbols come from; blank outside Weather. */
const symbolsModel = computed(() => (weather.value ? (source.value?.symbols_model ?? "") : ""));

/** The loaded symbols are the selected Weather source's. */
const symbolsCurrent = computed(() => !!symbolsModel.value && state.symbolsMatrix?.model === symbolsModel.value);

/** The area the selected Weather source's towns were chosen from, once its town forecasts are in. */
const symbolsBbox = computed(() => (symbolsCurrent.value ? (state.symbolsMatrix?.bbox ?? null) : null));

/**
 * False from the moment the source changes until its own timeline has landed.
 * In Weather the timeline *is* the symbols': the run and times Forti answered for.
 */
const timelineCurrent = computed(() =>
  weather.value
    ? symbolsCurrent.value
    : !!source.value && state.timelineFor === layerKey(source.value) && state.edrFor === keyOf(source.value),
);

/**
 * Something the frame is waiting for is on its way: the catalogue, or the
 * selected source's runs and EDR description. The pieces that need it stand in
 * as skeletons at their final size meanwhile, so nothing moves when it lands.
 */
const failed = computed(() => (weather.value ? state.symbolsFailed : !!state.sourceError));

const loading = computed(
  () => state.status === "loading" || (!!source.value && !timelineCurrent.value && !failed.value),
);

/** The source's load failed and nothing is coming: skeletons stay, but stop promising. */
const stalled = computed(() => failed.value && !timelineCurrent.value);

/**
 * The runs the run picker offers. In Weather, one: the run the symbols were
 * built from — Forti holds a model's latest alone — so the pill reads it and
 * offers no choice.
 */
const runChoices = computed<TimelineRun[]>(() => {
  if (!weather.value) return state.timeline?.runs ?? [];
  const matrix = state.symbolsMatrix;
  return matrix && symbolsCurrent.value ? [{ reference_time: matrix.reference_time, valid_times: matrix.times }] : [];
});

const selectedRun = computed(() =>
  weather.value ? (runChoices.value[0]?.reference_time ?? "") : (state.timeline?.selected ?? ""),
);

const run = computed(() => {
  if (!timelineCurrent.value) return null;
  return runChoices.value.find((r) => r.reference_time === selectedRun.value) ?? null;
});

const times = computed(() => run.value?.valid_times ?? []);

const time = computed(() => times.value[state.step] ?? null);

/**
 * The newest run on offer forecasts nothing still to come — its feed has
 * stopped — and it is the one on screen. An older run picked on purpose is not
 * flagged: it is old because the visitor chose it.
 */
const stale = computed(() => {
  if (!run.value || !isStale(times.value, now.value)) return false;
  return weather.value || state.timeline?.runs[0]?.reference_time === run.value.reference_time;
});

/**
 * The run and step on screen, or nulls while they are unknown — a layer still
 * loading — so a link's are not overwritten before they are opened. In
 * Weather they are the symbols' run and time.
 */
const moment = computed(() =>
  timelineCurrent.value ? { run: selectedRun.value || null, time: time.value } : { run: null, time: null },
);

/**
 * The view on screen, written to the page's address so a copied URL opens it
 * (#53): model, layer, wind, and the run and step. Replaced, not pushed: Back leaves the viewer rather than undoing a
 * layer pick. Nothing is written until a selection exists, so a link is not
 * wiped before it is read, and one naming a model this visitor is not offered
 * gives way to the view they got.
 */
watch(
  () => [state.selection, !!windToDraw.value, moment.value, state.comparing] as const,
  ([selection, wind, onScreen, comparing]) => {
    if (selection && !comparing) writePageDeepLink({ ...selection, wind, ...onScreen });
  },
);

/** The scalar variable on the map; the wind pair is drawn beside it, from `windToDraw`. */
const variable = computed(() => source.value?.variable ?? null);

const parameter = computed<EdrParameter | null>(() =>
  variable.value && state.edr && timelineCurrent.value ? (state.edr.parameter_names[variable.value] ?? null) : null,
);

/** The selected source's scalar variable: what the frame on screen must be a reading of to be the selection's. */
const selectedScalar = computed(() =>
  source.value && variable.value ? `${source.value.catalog}/${source.value.collection}/${variable.value}` : null,
);

/**
 * The raster frame on screen, as the map reports it each time a texture lands
 * or the raster is cleared. The map is its one writer.
 */
const frame = shallowRef<Frame | null>(null);

/**
 * The parameter the raster is painted with, and the legend drawn from: the
 * frame's own, not the selection's, so a quantity switch repaints only when
 * its texture has landed (`drawn.ts`).
 */
const shownParameter = computed(() => drawnParameter(frame.value, selectedScalar.value, parameter.value));

/** The raster's texture at a step of the run on screen. */
function textureUrlAt(at: string | null): string | null {
  const org = state.catalogue?.config.org;
  if (!org || !source.value || !variable.value || !at || !run.value) return null;
  return encodedPreviewUrl(org, source.value, variable.value, at, run.value.reference_time, dataVersion(run.value, at));
}

const textureUrl = computed(() => textureUrlAt(time.value));

/**
 * Each variable's runs answer (core #896), for the model on screen. A layer
 * switch within the model is answered from here; a model switch starts it
 * afresh, so a run published since is seen — as it always was. A variable
 * whose answer failed is marked, not retried until then.
 */
const variableRuns = reactive<Record<string, RunsResponse>>({});
const failedRuns = reactive<Record<string, true>>({});
const runsInFlight = new Map<string, Promise<RunsResponse>>();
let runsModel: string | null = null;

function runsFor(current: Source, variable: string): Promise<RunsResponse> {
  const model = keyOf(current);
  if (runsModel !== model) {
    for (const key of Object.keys(variableRuns)) delete variableRuns[key];
    for (const key of Object.keys(failedRuns)) delete failedRuns[key];
    runsInFlight.clear();
    runsModel = model;
  }
  const key = variableKey(current, variable);
  let pending = runsInFlight.get(key);
  if (!pending) {
    pending = loadRuns(current, variable).then(
      (answer) => {
        if (runsModel === model) variableRuns[key] = answer;
        return answer;
      },
      (error) => {
        if (runsModel === model) {
          runsInFlight.delete(key);
          failedRuns[key] = true;
        }
        throw error;
      },
    );
    runsInFlight.set(key, pending);
  }
  return pending;
}

/** One overlay variable's listing of the run on screen: null where its answer has none, or is not in. */
function listedRun(variable: string): Run | null {
  if (!source.value || !run.value) return null;
  // The wind and pressure bindings are of the selected source's own model.
  const answer = variableRuns[variableKey(source.value, variable)];
  const reference = run.value.reference_time;
  const listed = answer?.runs.find((r) => r.reference_time === reference) ?? answer?.latest_complete;
  return listed?.reference_time === reference ? listed : null;
}

/**
 * One overlay variable's steps in the run on screen: null until its answer is
 * in. If its answer failed, every step of the raster — the overlay is then
 * drawn as it was before it knew its own steps, rather than silently dropped.
 */
function stepsOf(variable: string | undefined): string[] | null {
  if (!variable || !source.value || !run.value) return null;
  const key = variableKey(source.value, variable);
  if (failedRuns[key]) return times.value;
  if (!variableRuns[key]) return null;
  return listedRun(variable)?.valid_times ?? [];
}

/** The overlays' own steps are asked for as soon as they are wanted, beside the layer's. */
watch(
  () => [windToDraw.value, pressureToDraw.value, source.value] as const,
  ([wind, pressure, current]) => {
    if (!current) return;
    const wanted = [wind?.u, wind?.v, pressure?.variable].filter((v): v is string => !!v);
    // A failure is recorded by `runsFor`, and `stepsOf` reads it.
    for (const variable of wanted) runsFor(current, variable).catch(() => {});
  },
  { immediate: true },
);

/** The steps the wind can be drawn at: those both components hold. Null until they are known, or with no wind to draw. */
const windSteps = computed(() => {
  const wind = windToDraw.value;
  return wind ? pairSteps(stepsOf(wind.u), stepsOf(wind.v)) : null;
});

/** The steps the pressure variable holds. Null until they are known, or with none to draw. */
const pressureSteps = computed(() => stepsOf(pressureToDraw.value?.variable));

/**
 * The wind pair's texture for the same run and step as the raster, if the pair holds it (`overlayTime`).
 *
 * `run` and `time` come from the scalar source's timeline, and are the wind's
 * too: a source is one collection, and the wind binding found for the selected
 * source slug is a binding of that same collection, so both quantities are read
 * from one run's items.
 */
function windUrlAt(step: string | null): string | null {
  const org = state.catalogue?.config.org;
  const wind = windToDraw.value;
  // Both components, explicitly: the admin cannot save a vector binding with
  // one of them missing, but a catalogue that somehow carried one would throw
  // out of this computed and take the map down with it. No wind is the honest
  // answer to half a pair.
  const at = overlayTime(windSteps.value, step);
  if (!org || !wind?.u || !wind.v || !at || !run.value) return null;
  // Each component's step has its own data: a correction to either is another texture.
  return vectorPreviewUrl(org, wind, at, run.value.reference_time, {
    u: dataVersion(listedRun(wind.u), at),
    v: dataVersion(listedRun(wind.v), at),
  });
}

const windTextureUrl = computed(() => windUrlAt(time.value));

/**
 * The pressure variable's texture for the same run and step as the raster, if it holds it.
 *
 * Keyed by the pressure variable's own token and data, not the source's: the source
 * listing's `version` is the selected scalar's, and an immutable reply cached
 * under it would keep msl at a range it no longer has. When msl is itself the
 * selected raster, this is the raster's URL, and one fetch answers both.
 */
function pressureUrlAt(step: string | null): string | null {
  const org = state.catalogue?.config.org;
  const pressure = pressureToDraw.value;
  const at = overlayTime(pressureSteps.value, step);
  if (!org || !source.value || !pressure || !at || !run.value) return null;
  return encodedPreviewUrl(
    org,
    source.value,
    pressure.variable,
    at,
    run.value.reference_time,
    dataVersion(listedRun(pressure.variable), at),
    pressure.version,
  );
}

const pressureTextureUrl = computed(() => pressureUrlAt(time.value));

/** The area sets of the model and quantity on screen. None in Weather, which binds no quantity. */
const areaSets = computed(() => source.value?.areas ?? []);

/** Where the choice of a set is remembered: each model has its own, for each quantity. */
const areasPlace = computed(() => `${state.selection?.source}/${state.selection?.quantity}`);

const areaSet = computed(() => chosenSet(areaSets.value, state.areas.chosen[areasPlace.value]));

/** Areas as the Overlays control lists them: absent where no model has any over this quantity. */
const areasOverlay = computed(() =>
  offersAreas(quantity.value)
    ? { on: state.areas.on, unavailable: areaSet.value ? null : `Not made for ${source.value?.name}` }
    : null,
);

/** How many overlays are on the map: the control's badge. */
const overlaysOn = computed(() => (areasOverlay.value?.on && !areasOverlay.value.unavailable ? 1 : 0));

/** Whether the layer is drawn: always, unless it was taken out from under its areas. */
const layerDrawn = computed(() => state.layerBeneath || overlaysOn.value === 0);

// Without the areas, or over another quantity, a map with no layer is nothing anyone asked for.
watch([overlaysOn, () => state.selection?.quantity], ([on], [, quantityBefore]) => {
  if (!on || state.selection?.quantity !== quantityBefore) state.layerBeneath = true;
});

/** Which areas the run on screen has, once asked; null until then. */
const runAreas = shallowRef<RunShapes[] | null>(null);
const areasFailed = ref(false);

const areasListing = computed(() =>
  state.areas.on && areaSet.value && run.value ? runShapesUrl(areaSet.value, run.value.reference_time) : null,
);

async function loadRunAreas(url: string) {
  try {
    const { shapes } = await loadRunShapes(url);
    if (areasListing.value !== url) return;
    runAreas.value = shapes;
    areasFailed.value = false;
  } catch {
    // One that was here stays: a failed second look takes nothing off the map.
    if (areasListing.value === url && !runAreas.value) areasFailed.value = true;
  }
}

watch(
  areasListing,
  (url) => {
    runAreas.value = null;
    areasFailed.value = false;
    if (url) void loadRunAreas(url);
  },
  { immediate: true },
);

// A run's areas are made after it, a day at a time: asked for again while the step on screen waits for its own.
watch(now, () => {
  const url = areasListing.value;
  if (url && (areasFailed.value || (runAreas.value && mayStillCome(runAreas.value, time.value)))) void loadRunAreas(url);
});

const areasLoading = computed(() => !!areasListing.value && !runAreas.value && !areasFailed.value);

/** The areas covering the step on screen. */
const areasShown = computed(() => (runAreas.value ? shapesAt(runAreas.value, time.value) : null));

/** The address the map draws areas from; null when there are none to draw. */
const areasUrl = computed(() => areasShown.value?.url ?? null);

/**
 * Everything the map draws at a step of the run, for playback to load ahead of
 * it (`playback.ts`): none in Weather, whose towns come all at once. Null while
 * it is not known which: the overlays' own steps, or the run's areas, are on
 * their way.
 */
function addressesAt(index: number): string[] | null {
  if (weather.value) return [];
  const at = times.value[index] ?? null;
  if ((windToDraw.value && !windSteps.value) || (pressureToDraw.value && !pressureSteps.value) || areasLoading.value) return null;
  const areas = runAreas.value ? shapesAt(runAreas.value, at)?.url : null;
  return [textureUrlAt(at), windUrlAt(at), pressureUrlAt(at), areas].filter((url): url is string => !!url);
}

/** What is on the map, but for the step. */
const subject = computed(() =>
  JSON.stringify([
    source.value && layerKey(source.value),
    selectedRun.value,
    !!windToDraw.value,
    !!pressureToDraw.value,
    areasListing.value,
  ]),
);

const areaLevels = computed(() =>
  areaSet.value ? levelsOf(runAreas.value ?? [], areasShown.value, state.areas.off[setKey(areaSet.value)]) : [],
);

const areasPeriod = computed(() => periodText(areasShown.value, zone.value));

/** Why areas that are switched on are not on the map; null when they are, or are on their way. */
const areasNote = computed(() => {
  if (areasFailed.value) return "Could not be loaded";
  if (!runAreas.value || !time.value || areasShown.value) return null;
  // Past the last day made, it cannot be told whether another is coming: a product may cover part of a run.
  return runAreas.value.length === 0 ? "Not ready for this run yet" : "None at this step";
});

function setAreasOn(on: boolean) {
  state.areas.on = on;
}

function setAreasFill(fill: number) {
  state.areas.fill = fill;
}

function setLayerOpacity(opacity: number) {
  state.layerOpacity = sanitizeLayerOpacity(opacity);
}

function setLayerBeneath(on: boolean) {
  state.layerBeneath = on;
}

function pickAreaSet(key: string) {
  state.areas.chosen[areasPlace.value] = key;
}

function setAreaLevel(level: number, on: boolean) {
  if (!areaSet.value) return;
  const key = setKey(areaSet.value);
  state.areas.off[key] = switchLevel(state.areas.off[key], level, on);
}

/**
 * What a switch frames (`map/framing.ts`): the Weather area while in Weather,
 * the model's EDR extent otherwise — each only once it is the current
 * selection's, so a switch never frames the model it left.
 */
const frameBounds = computed<Extent | null>(() => {
  if (weather.value) return symbolsCurrent.value ? extentOf(state.symbolsMatrix?.bbox) : null;
  if (!source.value || state.edrFor !== keyOf(source.value) || !state.edr) return null;
  return extentOf(state.edr.extent.spatial.bbox);
});

/**
 * Counts the switches that ask to be framed: another model, and every entry
 * into Weather. Not the opening selection — the viewer opens on the operator's
 * view as set — and not a quantity switch on the same model.
 */
const frameRequests = ref(0);

watch(
  () => [source.value ? keyOf(source.value) : null, weather.value] as const,
  ([key, inWeather], previous) => {
    if (!previous || previous[0] === null) return;
    if (key !== previous[0] || (inWeather && !previous[1])) frameRequests.value++;
  },
);

/** The towns the map draws in Weather at the step on screen; null outside Weather. */
const symbolsToDraw = computed(() =>
  weather.value && symbolsCurrent.value ? symbolsAt(state.symbolsMatrix, time.value) : null,
);

/** Load a Weather source's town forecasts. An answer for a model the user has since left is dropped. */
async function loadSymbols(model: string) {
  state.symbolsLoading = true;
  state.symbolsFailed = false;
  try {
    const matrix = await loadPlaces(model);
    if (symbolsModel.value !== model) return;
    state.symbolsMatrix = matrix;
  } catch {
    if (symbolsModel.value === model) state.symbolsFailed = true;
  } finally {
    if (symbolsModel.value === model) state.symbolsLoading = false;
  }
}

// Every entry into Weather asks again — a newer run may have been published
// since — and so does a switch to another Weather source. The route answers
// from its cache (or a 304), so the ask is cheap.
watch(
  symbolsModel,
  (model) => {
    if (model) void loadSymbols(model);
  },
  { immediate: true },
);

/**
 * The moment on screen when the user last switched between Weather and a
 * raster: their timelines differ, so the step is found again in the new one
 * (`nearestStep`) once it is there, rather than reset to its start.
 */
let carried: string | null = null;

/**
 * Weather's times are the symbols', which land after the selection moved to
 * them: a Weather source opened afresh — on load, or by a model switch — opens
 * at now once they are on screen.
 */
let openWeatherAtNow = false;

watch(times, (next) => {
  if (next.length === 0) return;
  if (carried !== null) {
    state.step = nearestStep(next, carried);
    carried = null;
  } else if (openWeatherAtNow && weather.value) {
    state.step = openingStep(next, new Date());
  } else {
    return;
  }
  openWeatherAtNow = false;
});

async function load() {
  state.status = "loading";
  try {
    state.catalogue = await loadCatalogue();
    const linked = scalarView.value ? linkedSelection(scalarView.value, link) : null;
    // Weather's run and times are the symbols', not a layer's: a link opening on
    // Weather finds its time again in them, as a switch to Weather does.
    const weatherLink = !!linked && isWeather(linked.quantity);
    linkedTime = linked && !weatherLink && (link.run || link.time) ? link : null;
    if (weatherLink && link.time) carried = link.time;
    state.selection = scalarView.value
      ? (linked ?? openingSelection(scalarView.value, state.catalogue.weather?.opens ?? false))
      : null;
    openWeatherAtNow = carried === null && isWeather(state.selection?.quantity);
    if (scalarView.value && state.selection) noteMissed(selectionMissed(scalarView.value, link, state.selection));
    if (weatherLink && (link.run || link.time)) noteWeatherMissed();
    state.status = state.selection ? "ready" : "empty";
  } catch (error) {
    state.status = "error";
    state.error = String(error);
  }
}

/**
 * A layer switch loads its variable's runs (core #896), and the model's EDR
 * description when the model changed too. Until both are in, the timeline is
 * not current and no texture address is built, so the map never asks for a
 * step the new layer lacks. An answer, or a failure, for a layer the user has
 * since left is dropped: only the current layer may write the timeline or the
 * error. `keepRun` is the run on screen, kept where the layer has it.
 */
/** Adds `parts` to what the address asked for and did not get; the notice says it all, once. */
function noteMissed(parts: Missed) {
  if (Object.keys(parts).length) state.linkMissed = { ...state.linkMissed, ...parts };
}

/** The notice says `parts` and nothing else: a comparison's link is answered as one. */
function replaceMissed(parts: Missed) {
  state.linkMissed = Object.keys(parts).length ? parts : null;
}

/** A Weather link's run and time are checked against the symbols' once they are in. */
function noteWeatherMissed() {
  const stop = watch(
    () => [times.value, selectedRun.value] as const,
    ([held, run]) => {
      if (!held.length || !run) return;
      stop();
      noteMissed(weatherMissed(held, run, link));
    },
  );
}

/** The notice for what the address asked for and did not get, in the zone times are shown in; null once dismissed. */
const linkNotice = computed(() => (state.linkMissed ? noticeText(state.linkMissed, zone.value) : null));

function dismissLinkNotice() {
  state.linkMissed = null;
}

async function loadLayer(current: Source, variable: string, keepRun: string | null) {
  const key = variableKey(current, variable);
  const stillWanted = () => !!source.value && layerKey(source.value) === key;
  const model = keyOf(current);
  const linked = linkedTime;
  linkedTime = null;
  try {
    const [runs, edr] = await Promise.all([
      runsFor(current, variable),
      state.edrFor === model && state.edr ? state.edr : loadEdr(current),
    ]);
    if (!stillWanted()) return;
    state.edr = edr;
    state.edrFor = model;
    state.timeline = buildTimeline(runs, keepRun);
    state.timelineFor = key;
    // At now; the step a switch carried (`carried`) is found again once these times are on screen instead.
    const opened = state.timeline.runs.find((r) => r.reference_time === state.timeline?.selected);
    state.step = openingStep(opened?.valid_times ?? [], new Date());
    // The link's run and step, on the first layer only; one the viewer does not offer opens its usual.
    const moment = linked ? linkedMoment(state.timeline, linked, new Date()) : null;
    if (moment) {
      state.timeline.selected = moment.run;
      state.step = moment.step;
      noteMissed(moment.missed);
    }
    state.sourceError = null;
  } catch (error) {
    if (stillWanted()) state.sourceError = String(error);
  }
}

watch(
  source,
  (current) => {
    // Weather draws no variable: its timeline is the symbols'. The layer's
    // timeline is kept for the switch back.
    if (!current?.variable || layerKey(current) === state.timelineFor) return;
    const sameModel = state.edrFor === keyOf(current);
    if (!sameModel) state.playing = false;
    // The last layer's failure is not this one's.
    state.sourceError = null;
    void loadLayer(current, current.variable, sameModel ? (state.timeline?.selected ?? null) : null);
  },
  { immediate: true },
);

function pickQuantity(slug: string) {
  if (!scalarView.value || !state.selection) return;
  if (isWeather(slug) !== weather.value) state.playing = false;
  // Every layer has its own steps, so the moment on screen is found again in
  // the new one rather than reset to its start.
  carried = time.value;
  openWeatherAtNow = false;
  state.selection = selectQuantity(scalarView.value, state.selection, slug);
}

/**
 * Another model opens on its latest run at now, on the quantity on
 * the map when it draws it, else on its own first. A quantity picked in the
 * rail that moves the model keeps the moment instead (`pickQuantity`).
 */
function pickSource(slug: string) {
  if (!scalarView.value || !state.selection) return;
  carried = null;
  const next = selectSource(scalarView.value, state.selection, slug);
  if (isWeather(next.quantity) !== weather.value) state.playing = false;
  openWeatherAtNow = isWeather(next.quantity);
  state.selection = next;
}

/** Changes some of the wind settings, and remembers them; the caller is the dropup, whose controls keep each in range. */
function setWind(changes: Partial<WindSettings>) {
  const next = changeWind({ shown: state.wind, ownOn: ownWindOn }, changes);
  ownWindOn = next.ownOn;
  Object.assign(state.wind, next.shown);
  // Saved here, not by a watcher on `state.wind`: a reset during a link visit
  // may move only the visitor's own `on`, which nothing on screen shows.
  saveWindSettings(rememberedWind(next));
}

/** Back to the defaults, `on` included: a reset is the visitor's own choice. */
function resetWind() {
  setWind(DEFAULT_WIND);
}

/** Pick the basemap for the kind of layer on screen; the other kind keeps its own. */
function setBasemap(name: BasemapName) {
  state.basemaps[weather.value ? "weather" : "raster"] = name;
}

function setTimeMode(mode: TimeMode) {
  state.timeMode = mode;
}

/** Changes some of the pressure switches. */
function setPressure(changes: Partial<PressureSettings>) {
  Object.assign(state.pressure, changes);
}

function pickRun(referenceTime: string) {
  // In Weather there is one run, the symbols', and nothing to pick.
  if (weather.value) return;
  const picked = state.timeline?.runs.find((r) => r.reference_time === referenceTime);
  if (state.timeline && picked) {
    // Another run opens at now; a time carried from a switch whose layer never loaded is not this one's.
    carried = null;
    state.timeline.selected = referenceTime;
    state.step = openingStep(picked.valid_times, new Date());
  }
}

/**
 * One model at one moment, as a comparison leaves it: its run and time where
 * the viewer has them already, else once they are loaded, as a link's are.
 */
function openMoment(selection: Selection, reference: string | null, at: string | null) {
  const next = scalarView.value ? sourceOf(scalarView.value, selection) : undefined;
  if (!next?.variable) return;
  carried = null;
  openWeatherAtNow = false;
  const held =
    state.timelineFor === layerKey(next) && state.edrFor === keyOf(next)
      ? state.timeline?.runs.find((r) => r.reference_time === reference)
      : undefined;
  if (state.timeline && held) {
    state.timeline.selected = held.reference_time;
    state.step = at ? nearestStep(held.valid_times, at) : openingStep(held.valid_times, new Date());
    state.selection = selection;
    return;
  }
  // Runs are asked for again: the comparison may have opened one published since.
  runsModel = null;
  state.timelineFor = null;
  linkedTime = { ...NO_LINK, run: reference, time: at };
  if (next === source.value) void loadLayer(next, next.variable, null);
  else state.selection = selection;
}

function setStep(index: number) {
  if (index >= 0 && index < times.value.length) state.step = index;
}

function setPlaying(playing: boolean) {
  state.playing = playing && times.value.length > 1;
}

export function useViewer() {
  return {
    // Shared by reference; components read it and change it only through the actions below.
    state,
    scalarQuantities,
    scalarView,
    quantity,
    source,
    windBinding,
    windToDraw,
    pressureOverlay,
    pressureToDraw,
    timelineCurrent,
    loading,
    stalled,
    run,
    times,
    time,
    now,
    stale,
    variable,
    parameter,
    selectedScalar,
    frame,
    shownParameter,
    textureUrl,
    windTextureUrl,
    pressureTextureUrl,
    areaSets,
    areaSet,
    areasOverlay,
    overlaysOn,
    areasLoading,
    areasUrl,
    areaLevels,
    areasPeriod,
    areasNote,
    setAreasOn,
    setAreasFill,
    layerDrawn,
    setLayerOpacity,
    setLayerBeneath,
    pickAreaSet,
    setAreaLevel,
    weather,
    basemap,
    localZone,
    zone,
    linkNotice,
    dismissLinkNotice,
    noteMissed,
    replaceMissed,
    openMoment,
    runChoices,
    selectedRun,
    symbolsModel,
    symbolsBbox,
    symbolsToDraw,
    frameBounds,
    frameRequests,
    load,
    pickQuantity,
    pickSource,
    pickRun,
    addressesAt,
    subject,
    setStep,
    setPlaying,
    setWind,
    resetWind,
    setPressure,
    setBasemap,
    setTimeMode,
  };
}
