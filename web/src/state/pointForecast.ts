/**
 * The Weather layer's point forecast: a click on the map asks the selected
 * source's Forti model for that one place, shows it in a popup, and — once
 * the user switches the meteogram on — draws it as a meteogram along the
 * bottom of the screen.
 *
 * The meteogram stays on once switched on: every later click redraws it for
 * the new place with no popup in between, until the user closes it. While a
 * new place loads, the last chart stays up; if the new place has no forecast,
 * the chart and its pin stay where they were and the panel says why. Nothing
 * here is remembered between visits.
 *
 * A pick is a town (its own point and name, from the symbol under the click)
 * or wherever the click landed (its coordinates, and no name). Only the
 * latest pick may write: an answer for a place the user has since left, or
 * after the meteogram was closed, is dropped.
 */

import { computed, shallowReactive } from "vue";
import { loadPointForecast } from "../api/client";
import { LABELS } from "../meteogram/labels";
import { nearestPointIndex, normalizeForecast } from "../meteogram/normalize";
import { meteogramRows, type TooltipRow } from "../meteogram/tooltipRows";
import type { ForecastJSON } from "../meteogram/types";

/** Where a forecast is for. `name` is a town's, or null for a point clicked anywhere else. */
export interface Pick {
  lon: number;
  lat: number;
  name: string | null;
}

/** A model's area: west, south, east, north, as the places route gives it. */
export type Bbox = [number, number, number, number];

export type Loader = (model: string, lat: number, lon: number) => Promise<ForecastJSON>;

/** What the latest pick came to. */
export type Status = "idle" | "loading" | "ready" | "outside" | "unavailable";

/** Why a pick made with the meteogram on left the chart where it was. */
export type Problem = "outside" | "unavailable";

interface State {
  /** Where the pin is: the latest pick, or the chart's own place after a pick that failed. */
  pin: Pick | null;
  status: Status;
  /** The latest pick's forecast, once `ready`: what the popup summarises. */
  forecast: ForecastJSON | null;
  /** The meteogram is switched on. */
  on: boolean;
  /** What the meteogram draws: the last pick that had a forecast. */
  shown: { pick: Pick; forecast: ForecastJSON } | null;
  /** The meteogram is on and the latest pick failed, and why. */
  problem: Problem | null;
  /** The place `problem` is about. */
  missed: Pick | null;
}

/** A town's name, or the point's coordinates with their hemispheres. */
export function placeLabel(pick: Pick): string {
  if (pick.name) return pick.name;
  const lat = `${Math.abs(pick.lat).toFixed(2)}° ${pick.lat < 0 ? "S" : "N"}`;
  const lon = `${Math.abs(pick.lon).toFixed(2)}° ${pick.lon < 0 ? "W" : "E"}`;
  return `${lat}, ${lon}`;
}

/** The point lies in the model's area, edges included. */
export function insideBbox([west, south, east, north]: Bbox, lon: number, lat: number): boolean {
  return lon >= west && lon <= east && lat >= south && lat <= north;
}

/**
 * Forti answers a point outside its grid with a 200 and an empty timeseries
 * (and `meta.error`), so an empty series, not a status, is what "outside" is.
 */
function hasForecast(document: ForecastJSON | null | undefined): document is ForecastJSON {
  return (document?.properties?.timeseries?.length ?? 0) > 0;
}

export interface StepSummary {
  /** Epoch ms of the step summarised. */
  t: number;
  symbolCode: string | null;
  /** The meteogram tooltip's own rows, so the popup and the chart say one thing one way. */
  rows: TooltipRow[];
}

/** The step of `forecast` nearest `time` (the step on screen), or its first with no time. */
export function stepSummary(forecast: ForecastJSON | null, time: string | null): StepSummary | null {
  const points = normalizeForecast(forecast);
  if (points.length === 0) return null;
  const wanted = time ? Date.parse(time) : NaN;
  const point = points[Number.isNaN(wanted) ? 0 : nearestPointIndex(points, wanted)]!;
  return { t: point.t, symbolCode: point.symbolCode, rows: meteogramRows(point, LABELS, "en") };
}

export function createPointForecast(load: Loader) {
  // Shallow: the forecast documents are read, never changed, and a deep proxy
  // over a few thousand values would only cost.
  const state = shallowReactive<State>({
    pin: null,
    status: "idle",
    forecast: null,
    on: false,
    shown: null,
    problem: null,
    missed: null,
  });

  /** Bumped by every pick and every reset; an answer carrying an older one is dropped. */
  let ticket = 0;

  const popupOpen = computed(() => state.pin !== null && !state.on);
  const panelOpen = computed(() => state.on && state.shown !== null);

  function land(mine: number, pick: Pick, status: Status, document: ForecastJSON | null) {
    if (mine !== ticket) return;
    state.status = status;
    state.forecast = status === "ready" ? document : null;
    if (!state.on) return;
    if (status === "ready" && document) {
      state.shown = { pick, forecast: document };
      state.problem = null;
      state.missed = null;
    } else if (status === "outside" || status === "unavailable") {
      state.problem = status;
      state.missed = pick;
      state.pin = state.shown?.pick ?? null;
    }
  }

  /** Ask `model` for `pick`. A point outside `bbox` is answered here, with no request. */
  function pick(model: string, bbox: Bbox | null, place: Pick) {
    const mine = ++ticket;
    state.pin = place;
    state.forecast = null;
    if (bbox && !insideBbox(bbox, place.lon, place.lat)) {
      land(mine, place, "outside", null);
      return;
    }
    state.status = "loading";
    load(model, place.lat, place.lon).then(
      (document) => land(mine, place, hasForecast(document) ? "ready" : "outside", document),
      () => land(mine, place, "unavailable", null),
    );
  }

  /** Switch the meteogram on, from the popup; only a pick with a forecast can be drawn. */
  function setOn(on: boolean) {
    if (!on) return close();
    if (state.status !== "ready" || !state.pin || !state.forecast) return;
    state.on = true;
    state.shown = { pick: state.pin, forecast: state.forecast };
  }

  /** Close the popup with the meteogram off: the pin goes with it. */
  function dismiss() {
    if (state.on) return;
    ticket++;
    state.pin = null;
    state.status = "idle";
    state.forecast = null;
  }

  /** Close the meteogram, or leave the Weather layer: everything is forgotten. */
  function close() {
    ticket++;
    Object.assign(state, {
      pin: null,
      status: "idle",
      forecast: null,
      on: false,
      shown: null,
      problem: null,
      missed: null,
    });
  }

  /** The model changed: ask the new one for the place on screen, if any. */
  function reload(model: string, bbox: Bbox | null) {
    const place = state.on ? (state.shown?.pick ?? null) : state.pin;
    if (place) pick(model, bbox, place);
  }

  return { state, popupOpen, panelOpen, pick, setOn, dismiss, close, reload };
}

let shared: ReturnType<typeof createPointForecast> | null = null;

/** The viewer's one point forecast, over GeoRiva's Forti route. */
export function usePointForecast() {
  shared ??= createPointForecast(loadPointForecast);
  return shared;
}
