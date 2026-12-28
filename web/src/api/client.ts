/** The viewer's reads of GeoRiva, over public HTTP routes only (ADR 0036). */

import { catalogueUrl, edrCollectionUrl, placesUrl, pointForecastUrl, runsUrl } from "./addresses";
import type { ForecastJSON } from "../meteogram/types";
import type { Catalogue, EdrCollection, PlacesMatrix, RunShapesResponse, RunsResponse, Source } from "./types";

export class HttpError extends Error {
  constructor(
    public readonly url: string,
    public readonly status: number,
  ) {
    super(`${status} from ${url}`);
  }
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new HttpError(url, response.status);
  return (await response.json()) as T;
}

export const loadCatalogue = () => getJson<Catalogue>(catalogueUrl());
export const loadRuns = (source: Source, variable: string) => getJson<RunsResponse>(runsUrl(source, variable));
export const loadEdr = (source: Source) => getJson<EdrCollection>(edrCollectionUrl(source));
/** A run's areas, by the address `runShapesUrl` builds. */
export const loadRunShapes = (url: string) => getJson<RunShapesResponse>(url);
/** One areas document, by the address core listed it at. */
export const loadShapes = (url: string) => getJson<GeoJSON.FeatureCollection>(url);

/**
 * One point's forecast. Not retried: a 503 here means the serving pair is
 * down or the model not loaded, which the user is told rather than kept
 * waiting on. A point outside the model's grid is a 200 with an empty
 * timeseries, not an error (`state/pointForecast.ts` reads it).
 */
export const loadPointForecast = (model: string, lat: number, lon: number) =>
  getJson<ForecastJSON>(pointForecastUrl(model, lat, lon));

/** How often a 503 from the places route is retried: it means "being prepared", which takes seconds. */
const PLACES_ATTEMPTS = 6;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A model's town forecasts. The route answers 503 with a `Retry-After` while
 * the reader is still loading a new run, or another request is building the
 * same matrix; both clear within seconds, so a few retries are waited out here
 * rather than shown as a failure.
 */
export async function loadPlaces(model: string): Promise<PlacesMatrix> {
  const url = placesUrl(model);
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (response.ok) return (await response.json()) as PlacesMatrix;
    if (response.status !== 503 || attempt >= PLACES_ATTEMPTS) throw new HttpError(url, response.status);
    const seconds = Number(response.headers.get("Retry-After"));
    await wait((Number.isFinite(seconds) && seconds > 0 ? seconds : 5) * 1000);
  }
}
