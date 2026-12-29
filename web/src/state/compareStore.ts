/**
 * Comparison mode's state: two to four models drawing one quantity at one
 * moment, as one composable its components share.
 *
 * The rules are `compare.ts`'s; this file holds the choices, loads what each
 * model needs, and says what each map shows. It keeps its own runs and frames
 * beside the single view's (`store.ts`), which stands as it was left until the
 * comparison is closed. The basemap, the opacity and the time zone are the
 * viewer's, for both.
 *
 * A map is known by its `key`, not its place or its model: changing the
 * reference or a map's model moves or redraws a map that is already there.
 */

import { computed, reactive, shallowReactive, shallowRef, watch } from "vue";
import { encodedPreviewUrl } from "../api/addresses";
import { loadEdr, loadRuns } from "../api/client";
import type { EdrCollection, EdrParameter, Quantity, Source } from "../api/types";
import { renderContractGap } from "../map/colourTable";
import { readScalar } from "../map/sample";
import { loader } from "../map/loader";
import type { Texture } from "../map/texture";
import { useLayout } from "../ui/layout";
import {
  comparedDecimals,
  comparedValue,
  type CompareLayout,
  type Difference,
  difference,
  heldTime,
  isLayout,
  layoutsFor,
  layoutShown,
  MAX_MODELS,
  MIN_MODELS,
  offeredTimes,
  openingModels,
  outside,
  rangeNote,
  sameUnit,
  sharedRuns,
} from "./compare";
import { type CompareLink, readCompareLink, writeCompareLink } from "./compareLink";
import { stepLabel } from "./daystrip";
import { sameInstant, writePageSearch } from "./deepLink";
import type { MissedComparison } from "./linkNotice";
import { openingStep } from "./now";
import { createPlayback } from "./playback";
import { loadRemembered, saveRemembered } from "./storage";
import { useViewer } from "./store";
import type { TimeBar } from "./timeBar";
import { buildTimeline, dataVersion, type TimelineRun } from "./timeline";
import { isWeather, nearestStep } from "./weather";

export const LAYOUT_KEY = "georiva-forecast-viewer:compare-layout";

interface Entry {
  key: number;
  model: string;
  /** The run picked for it; null for its newest. */
  run: string | null;
}

/** One variable of one model: its runs, and how it is drawn. */
interface Layer {
  status: "loading" | "ready" | "failed";
  runs: TimelineRun[];
  newest: string | null;
  parameter: EdrParameter | null;
}

const LOADING: Layer = { status: "loading", runs: [], newest: null, parameter: null };

/** What one map has on it, or is waiting for. */
export interface MapFrame {
  /** The texture asked for last, and the one on the map. */
  wanted: string | null;
  url: string | null;
  texture: Texture | null;
  layer: string | null;
  time: string | null;
  error: string | null;
}

const NO_FRAME: MapFrame = { wanted: null, url: null, texture: null, layer: null, time: null, error: null };

export interface CellMessage {
  title: string;
  detail?: string;
  retry?: boolean;
}

/** One map of the comparison, as its strip and its map draw it. */
export interface Cell {
  key: number;
  model: string;
  name: string;
  descriptor: string;
  reference: boolean;
  source: Source | null;
  layer: string | null;
  loading: boolean;
  runs: TimelineRun[];
  run: TimelineRun | null;
  parameter: EdrParameter | null;
  url: string | null;
  /** The step drawn, as this model's run spells it. */
  time: string | null;
  /** Why the map has nothing on it; null when it has, or will. */
  message: CellMessage | null;
  /** What to know about the values it does show. */
  note: string | null;
}

export interface CellReading {
  value: string;
  unit: string;
  difference: Difference | null;
}

const viewer = useViewer();
const { phone } = useLayout();

const state = reactive({
  on: false,
  quantity: null as string | null,
  entries: [] as Entry[],
  /** The start time picked for every model, for a total since the run started. */
  sharedRun: null as string | null,
  /** The arrangement picked, here or on an earlier visit; null until one is. */
  layout: loadRemembered(LAYOUT_KEY, (raw) => (isLayout(raw) ? raw : null)) as CompareLayout | null,
  /** The moment asked for. The step shown is the nearest one offered, so a quantity with coarser steps does not lose it. */
  time: null as string | null,
  playing: false,
});

/** The place marked on every map. */
const point = shallowRef<{ lon: number; lat: number } | null>(null);

const layers = shallowReactive<Record<string, Layer>>({});
const descriptions = new Map<string, Promise<EdrCollection>>();
const frames = shallowReactive<Record<number, MapFrame>>({});

let nextKey = 1;
const entryOf = (model: string, run: string | null = null): Entry => ({ key: nextKey++, model, run });

/** The comparison the address named, until its runs and time have been looked for. */
let linked: CompareLink | null = typeof location === "undefined" ? null : readCompareLink(location.search);

// ---- the quantity and its models ----

/** What can be compared: every quantity drawn as a raster. */
const quantities = computed<Quantity[]>(() => viewer.scalarQuantities.value.filter((q) => !isWeather(q.slug)));
const quantity = computed(() => quantities.value.find((q) => q.slug === state.quantity) ?? null);

const drawnBy = (q: Quantity) => state.entries.filter((e) => q.sources.some((s) => s.slug === e.model)).length;

/** The quantities to pick from; one that fewer than two of the chosen models draw cannot be. */
const choices = computed(() => quantities.value.map((q) => ({ quantity: q, enabled: drawnBy(q) >= MIN_MODELS })));

/** The models not on a map yet. */
const addable = computed(() =>
  state.entries.length >= MAX_MODELS
    ? []
    : (quantity.value?.sources ?? []).filter((s) => !state.entries.some((e) => e.model === s.slug)),
);

const available = computed(() => !phone.value && !viewer.weather.value && (viewer.quantity.value?.sources.length ?? 0) >= MIN_MODELS);

// ---- what each model has ----

const layerOf = (source: Source) => `${source.catalog}/${source.collection}/${source.variable}`;

async function loadLayer(source: Source) {
  const key = layerOf(source);
  const waiting = { ...LOADING };
  layers[key] = waiting;
  const collection = `${source.catalog}/${source.collection}`;
  let description = descriptions.get(collection);
  if (!description) {
    description = loadEdr(source);
    descriptions.set(collection, description);
  }
  try {
    const [runs, edr] = await Promise.all([loadRuns(source, source.variable!), description]);
    if (layers[key] !== waiting) return;
    const { runs: offered, selected } = buildTimeline(runs, null);
    const parameter = edr.parameter_names[source.variable!] ?? null;
    layers[key] = { status: "ready", runs: offered, newest: selected, parameter };
  } catch {
    descriptions.delete(collection);
    if (layers[key] === waiting) layers[key] = { ...LOADING, status: "failed" };
  }
}

const bound = computed(() =>
  state.entries.map((entry) => {
    const source = quantity.value?.sources.find((s) => s.slug === entry.model && s.variable) ?? null;
    const layer = source ? (layers[layerOf(source)] ?? LOADING) : null;
    return { entry, source, layer };
  }),
);

watch(
  () => (state.on ? bound.value.flatMap(({ source }) => source ?? []) : []),
  (sources) => {
    for (const source of sources) if (!layers[layerOf(source)]) void loadLayer(source);
  },
);

/** Every model's runs are in, or have failed. */
const settled = computed(() => state.on && bound.value.every(({ layer }) => layer?.status !== "loading"));

const usable = (parameter: EdrParameter | null | undefined): parameter is EdrParameter =>
  !!parameter && renderContractGap(parameter) === null;

/** The parameter every map is coloured by: the reference's, or the first that draws this quantity. */
const scale = computed<EdrParameter | null>(() => {
  for (const { layer } of bound.value) if (usable(layer?.parameter)) return layer.parameter;
  return null;
});

const comparable = (layer: Layer | null) =>
  !!layer && usable(layer.parameter) && !!scale.value && sameUnit(layer.parameter, scale.value) && layer.runs.length > 0;

// ---- runs ----

const total = computed(() => quantity.value?.total_since_run_start ?? false);

/** The start times to pick from for a total since the run started; null for any other quantity. */
const sharedStarts = computed<string[] | null>(() => {
  if (!total.value) return null;
  return sharedRuns(bound.value.filter(({ layer }) => comparable(layer)).map(({ layer }) => layer!.runs));
});

/** The start time every model is drawn from, when they share one. */
const sharedStart = computed(() => {
  const starts = sharedStarts.value ?? [];
  return starts.find((s) => sameInstant(s, state.sharedRun)) ?? starts[0] ?? null;
});

function runOf({ entry, layer }: { entry: Entry; layer: Layer | null }): TimelineRun | null {
  if (!layer) return null;
  const wanted = sharedStart.value ?? entry.run;
  return (
    layer.runs.find((r) => sameInstant(r.reference_time, wanted)) ??
    layer.runs.find((r) => r.reference_time === layer.newest) ??
    null
  );
}

/** The runs being compared, in the maps' order. */
const compared = computed(() =>
  bound.value.filter(({ layer }) => comparable(layer)).map((b) => ({ ...b, run: runOf(b)! })),
);

// ---- time ----

const offered = computed(() => offeredTimes(compared.value.map(({ run }) => run.valid_times)));

/** The times on offer. Held while a model is loading, so the maps already drawn stay where they are. */
const times = shallowRef<string[]>([]);

const step = computed(() => nearestStep(times.value, state.time));
const time = computed(() => times.value[step.value] ?? null);

watch([settled, offered], () => {
  if (!settled.value) return;
  times.value = offered.value;
  if (!times.value.length) return;
  state.time ??= times.value[openingStep(times.value, new Date())];
  if (linked) noteLinkedMoment(linked);
  linked = null;
});

function setStep(index: number) {
  if (index >= 0 && index < times.value.length) state.time = times.value[index];
}

function setPlaying(playing: boolean) {
  state.playing = playing && times.value.length > 1;
}

const playing = computed(() => state.playing);

const bar: TimeBar = {
  times,
  time,
  step,
  playing,
  // A step is loaded once every map has it, so the maps move together.
  ...createPlayback({
    view: "comparison",
    loader,
    shown: () => state.on,
    phone,
    playing,
    times,
    step,
    setStep,
    addressesAt: (index) => (settled.value ? bound.value.flatMap((b) => drawnAt(b, times.value[index])?.url ?? []) : null),
    // Two maps changing places change nothing that is loaded.
    subject: () => JSON.stringify(bound.value.map((b) => `${b.source && layerOf(b.source)} ${runOf(b)?.reference_time}`).sort()),
  }),
  current: settled,
  stalled: computed(() => false),
  setStep,
  setPlaying,
};

// ---- the maps ----

const zoned = (iso: string) => stepLabel(iso, viewer.zone.value);

function messageFor(source: Source | null, layer: Layer | null, run: TimelineRun | null, name: string): CellMessage | null {
  if (!source || !layer) {
    return { title: `${name} does not have ${quantity.value?.name ?? "this quantity"}`, detail: "Its map comes back with a quantity it has." };
  }
  if (layer.status === "loading") return null;
  if (layer.status === "failed") {
    return { title: "Could not be loaded", detail: "The other models are not held up.", retry: true };
  }
  if (!layer.parameter) return { title: "Could not be drawn", detail: "GeoRiva does not describe this variable." };
  const gap = renderContractGap(layer.parameter);
  if (gap) return { title: "Could not be drawn", detail: gap };
  if (scale.value && !sameUnit(layer.parameter, scale.value)) {
    const unit = (p: EdrParameter) => p.unit?.symbol || "no unit";
    return { title: `Measured in ${unit(layer.parameter)}, not ${unit(scale.value)}`, detail: "It cannot be read on the shared colour scale." };
  }
  if (!run) return { title: "No complete run yet" };
  if (!settled.value) return null;
  if (!time.value) return { title: "No time in common" };
  const side = outside(run.valid_times, time.value);
  if (side === "after") {
    return { title: `Forecast ends ${zoned(run.valid_times[run.valid_times.length - 1])}`, detail: "The other models carry on." };
  }
  return side === "before" ? { title: `Forecast starts ${zoned(run.valid_times[0])}` } : null;
}

const nameOf = (model: string) => viewer.state.catalogue?.sources.find((s) => s.slug === model)?.name ?? model;

/** The step a map draws at `moment`, as its run spells it, and its texture; null where it draws none. */
function drawnAt(b: (typeof bound.value)[number], moment: string | null): { time: string; url: string } | null {
  const { source, layer } = b;
  const org = viewer.state.catalogue?.config.org;
  const run = runOf(b);
  const at = comparable(layer) && run && moment ? heldTime(run.valid_times, moment) : null;
  if (!org || !source?.variable || !run || !at) return null;
  return { time: at, url: encodedPreviewUrl(org, source, source.variable, at, run.reference_time, dataVersion(run, at)) };
}

const cells = computed<Cell[]>(() =>
  bound.value.map((b, index) => {
    const { entry, source, layer } = b;
    const run = runOf(b);
    const name = nameOf(entry.model);
    const drawn = drawnAt(b, time.value);
    return {
      key: entry.key,
      model: entry.model,
      name,
      descriptor: viewer.state.catalogue?.sources.find((s) => s.slug === entry.model)?.descriptor ?? "",
      reference: index === 0,
      source,
      layer: source ? layerOf(source) : null,
      loading: layer?.status === "loading",
      runs: layer?.runs ?? [],
      run,
      parameter: layer?.parameter ?? null,
      time: drawn?.time ?? null,
      url: drawn?.url ?? null,
      message: messageFor(source, layer, run, name),
      note: drawn && scale.value ? rangeNote(layer!.parameter!, scale.value) : null,
    };
  }),
);

/** A map, as the loader knows it. */
const ownerOf = (key: number) => `map:${key}`;

/** Loads the texture a map wants. The last frame stays up meanwhile, unless it is of another variable. */
async function follow(cell: Cell) {
  const { key, url, layer, time: at } = cell;
  const now = frames[key] ?? NO_FRAME;
  if (url === now.wanted) return;
  if (!url) {
    frames[key] = NO_FRAME;
    loader.release(ownerOf(key));
    return;
  }
  frames[key] = { ...(now.layer === layer ? now : NO_FRAME), wanted: url, error: null };
  const wanted = () => frames[key]?.wanted === url;
  try {
    const texture = await loader.texture(ownerOf(key), url);
    if (wanted()) frames[key] = { wanted: url, url, texture, layer, time: at, error: null };
  } catch (error) {
    // A frame of another time must not stand in for the one that failed.
    if (wanted()) frames[key] = { ...NO_FRAME, wanted: url, error: String(error) };
  }
}

watch(cells, (now) => {
  for (const cell of now) void follow(cell);
  for (const key of Object.keys(frames).map(Number)) {
    if (now.some((c) => c.key === key)) continue;
    delete frames[key];
    loader.release(ownerOf(key));
  }
});

/** Each map has its step, or has failed to get it: playback moves on. */
const ready = computed(
  () =>
    settled.value &&
    cells.value.every(({ key, url }) => !url || frames[key]?.url === url || (frames[key]?.wanted === url && !!frames[key].error)),
);

function retry(key: number) {
  const cell = cells.value.find((c) => c.key === key);
  if (!cell?.source) return;
  if (layers[layerOf(cell.source)]?.status === "failed") void loadLayer(cell.source);
  else {
    frames[key] = NO_FRAME;
    void follow(cell);
  }
}

// ---- the marked place ----

/** What each map says at the marked place, by its key. */
const readings = computed<Record<number, CellReading>>(() => {
  const at = point.value;
  if (!at || !scale.value) return {};
  const decimals = comparedDecimals(quantity.value?.decimals ?? 0);
  const read = cells.value.flatMap((cell) => {
    const frame = frames[cell.key];
    if (!frame?.texture || frame.layer !== cell.layer) return [];
    const reading = readScalar(frame.texture, at.lon, at.lat, cell.parameter?.["x-georiva"].encoding);
    return [{ cell, frame, reading }];
  });
  const reference = read.find(({ cell }) => cell.parameter === scale.value);
  const said: Record<number, CellReading> = {};
  for (const one of read) {
    const value = comparedValue(one.reading, decimals);
    if (value === null) continue;
    // Mid-step, two maps may hold two times: no difference is taken between them.
    const together = reference && one !== reference && sameInstant(one.frame.time, reference.frame.time);
    said[one.cell.key] = {
      value,
      unit: one.cell.parameter?.unit?.symbol ?? "",
      difference: together ? difference(one.reading, reference.reading, decimals) : null,
    };
  }
  return said;
});

// ---- what the frame says ----

/** Why these runs cannot be shown together, or not fairly; null when they can. */
const warning = computed(() => {
  if (!settled.value || compared.value.length < MIN_MODELS) return null;
  if (!times.value.length) {
    const spans = compared.value.map(({ entry, run }) => {
      const steps = run.valid_times;
      return `${nameOf(entry.model)} runs from ${zoned(steps[0])} to ${zoned(steps[steps.length - 1])}`;
    });
    return `These runs have no time in common. ${spans.join("; ")}.`;
  }
  if (sharedStarts.value?.length === 0) {
    return "These models have no run that started at the same time, so their totals cover different periods.";
  }
  return null;
});

const layout = computed(() => layoutShown(state.layout, state.entries.length));
const layouts = computed(() => layoutsFor(state.entries.length));

// ---- in and out ----

function open(models: Entry[], slug: string, at: string | null) {
  for (const key of Object.keys(layers)) delete layers[key];
  descriptions.clear();
  viewer.setPlaying(false);
  times.value = [];
  point.value = null;
  Object.assign(state, { quantity: slug, entries: models, sharedRun: null, time: at, playing: false, on: true });
  viewer.state.comparing = true;
}

function enter() {
  const current = viewer.quantity.value;
  const model = viewer.source.value?.slug;
  if (!available.value || !current || !model) return;
  open(openingModels(current.sources, model).map((m) => entryOf(m)), current.slug, viewer.time.value);
}

/** Back to one map: the first model that draws the quantity, at the time on screen. */
function exit() {
  if (!state.on) return;
  const first = bound.value.find(({ source }) => source);
  const run = first ? runOf(first) : null;
  const at = time.value ?? state.time;
  const selection = first && state.quantity ? { quantity: state.quantity, source: first.entry.model } : null;
  Object.assign(state, { on: false, entries: [], playing: false });
  times.value = [];
  point.value = null;
  if (selection) viewer.openMoment(selection, run?.reference_time ?? null, at);
  viewer.state.comparing = false;
}

// A window made as narrow as a phone's has no room for two maps.
watch(phone, (small) => small && exit());

/** Opens the comparison the address named, or says why it is one model instead. */
function openLinked() {
  const link = linked;
  if (!link) return;
  const slug = link.quantity ?? viewer.state.selection?.quantity;
  const wanted = quantities.value.find((q) => q.slug === slug);
  const offers = (model: string) => !!wanted?.sources.some((s) => s.slug === model);
  // A model that lacks the quantity keeps its place; one the visitor is not offered at all has none.
  const known = link.models.filter((m) => viewer.state.catalogue?.sources.some((s) => s.slug === m.model));
  const enough = known.filter((m) => offers(m.model)).length >= MIN_MODELS;
  if (phone.value || !enough || !wanted) {
    linked = null;
    const shown = viewer.source.value?.name;
    // The one notice for it: the single view's own would say the same of its first model.
    if (shown) viewer.replaceMissed({ comparison: { single: { why: phone.value ? "phone" : "models", shown } } });
    return;
  }
  open(known.map((m) => entryOf(m.model, m.run)), wanted.slug, link.time);
  state.sharedRun = link.run;
  if (link.layout) state.layout = link.layout;
  const left = link.models.filter((m) => !known.includes(m)).map((m) => m.model);
  viewer.replaceMissed(left.length ? { comparison: { left } } : {});
}

/** The runs and the time a link named and the models no longer have. */
function noteLinkedMoment(link: CompareLink) {
  const runs = compared.value.flatMap(({ entry, run }) => {
    const asked = link.run && total.value ? link.run : link.models.find((m) => m.model === entry.model)?.run;
    return asked && !sameInstant(asked, run.reference_time)
      ? [{ model: nameOf(entry.model), asked, shown: run.reference_time }]
      : [];
  });
  // The address stops naming what is gone, and the menus stop holding it.
  for (const { entry, run } of compared.value) if (entry.run && !sameInstant(entry.run, run.reference_time)) entry.run = null;
  if (!sameInstant(state.sharedRun, sharedStart.value)) state.sharedRun = null;
  const missed: MissedComparison = {};
  if (runs.length) missed.runs = runs;
  if (link.time && time.value && !sameInstant(link.time, time.value)) missed.time = { asked: link.time, shown: time.value };
  if (Object.keys(missed).length) {
    viewer.noteMissed({ comparison: { ...viewer.state.linkMissed?.comparison, ...missed } });
  }
}

// At once, before the page draws: a link to a comparison never shows the single view first.
watch(() => viewer.state.status, (status) => status === "ready" && openLinked(), { flush: "sync" });

/** The address follows the comparison, as it does the single view. A run is written only where one was picked. */
watch(
  () => [state.on, state.entries.map((e) => ({ model: e.model, run: e.run })), state.quantity, time.value, layout.value, state.sharedRun] as const,
  ([on, models, slug, at, arrangement, run]) => {
    if (!on) return;
    // With one start for all, each model's own pick is not what is drawn.
    const link = { quantity: slug, time: at, layout: arrangement, run: total.value ? run : null };
    writePageSearch((search) =>
      writeCompareLink(search, { ...link, models: sharedStart.value ? models.map((m) => ({ ...m, run: null })) : models }),
    );
  },
);

// ---- the choices ----

function pickQuantity(slug: string) {
  if (choices.value.some((c) => c.quantity.slug === slug && c.enabled)) state.quantity = slug;
}

/** Another model on a map. One already on another map changes places with it. */
function pickModel(key: number, model: string) {
  const entry = state.entries.find((e) => e.key === key);
  if (!entry || entry.model === model) return;
  const other = state.entries.find((e) => e.model === model);
  if (other) Object.assign(other, { model: entry.model, run: entry.run });
  Object.assign(entry, { model, run: null });
}

function addModel(model: string) {
  if (addable.value.some((s) => s.slug === model)) state.entries.push(entryOf(model));
}

/** The last two stay: with one map there is nothing to compare, and Exit says so better. */
function removeModel(key: number) {
  if (state.entries.length > MIN_MODELS) state.entries = state.entries.filter((e) => e.key !== key);
}

/** Whether a map can change places by dragging: any but the reference, once there is another such map. */
const movable = (key: number) => state.entries.length > MIN_MODELS && state.entries.findIndex((e) => e.key === key) > 0;

/** Two maps change places, each keeping its model and run. The reference is changed by asking for it, never by a drop. */
function swapMaps(a: number, b: number) {
  if (a === b || !movable(a) || !movable(b)) return;
  const [first, second] = [a, b].map((key) => state.entries.find((e) => e.key === key)!);
  state.entries = state.entries.map((e) => (e === first ? second : e === second ? first : e));
}

function makeReference(key: number) {
  const entry = state.entries.find((e) => e.key === key);
  if (entry) state.entries = [entry, ...state.entries.filter((e) => e !== entry)];
}

function pickRun(key: number, reference: string) {
  const entry = state.entries.find((e) => e.key === key);
  if (entry) entry.run = reference;
}

function pickSharedRun(reference: string) {
  state.sharedRun = reference;
}

function setLayout(choice: CompareLayout) {
  state.layout = choice;
  saveRemembered(LAYOUT_KEY, choice);
}

const canRemove = computed(() => state.entries.length > MIN_MODELS);

const on = computed(() => state.on);

export function useCompare() {
  return {
    on,
    available,
    quantity,
    choices,
    addable,
    canRemove,
    cells,
    frames,
    scale,
    settled,
    ready,
    total,
    sharedStarts,
    sharedStart,
    bar,
    point,
    readings,
    warning,
    layout,
    layouts,
    enter,
    exit,
    retry,
    pickQuantity,
    pickModel,
    addModel,
    removeModel,
    makeReference,
    movable,
    swapMaps,
    pickRun,
    pickSharedRun,
    setLayout,
  };
}
