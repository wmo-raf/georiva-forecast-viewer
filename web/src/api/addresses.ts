/**
 * Every address the viewer asks GeoRiva for, in one place.
 *
 * All relative to the page's own origin: the bundle is served from the same
 * host as the API, and that host is what names the organisation. The tile
 * routes carry the organisation in the path (core's ADR 0013), which the
 * catalogue's config supplies.
 */

import type { AreaSet, Source } from "./types";

export function catalogueUrl(): string {
  return "/api/forecast-viewer/";
}

/**
 * The route's maximum for a listing that carries times: naming a variable asks
 * for its times, and core holds that listing to 20 runs.
 */
const RUNS_LIMIT = 20;

/**
 * One variable's runs, each with the steps that hold it (core #896). A run's
 * own times are every step any variable has; an accumulation has no step 0, so
 * a layer's timeline must come from its variable, or it offers a step the map
 * cannot draw. `valid_times=1` is implied by `variable` on a core that knows
 * it, and keeps a core that does not answering with each run's own times.
 */
export function runsUrl(source: Source, variable: string): string {
  return `/api/runs/${source.catalog}/${source.collection}/?variable=${encodeURIComponent(variable)}&valid_times=1&limit=${RUNS_LIMIT}`;
}

/** The areas a set holds for one run. The run is written in full, `+` and all. */
export function runShapesUrl(set: AreaSet, referenceTime: string): string {
  const params = new URLSearchParams({ reference_time: referenceTime, variable: set.variable });
  return `/api/display/${set.catalog}/${set.collection}/?${params}`;
}

/** A Forti model's whole latest run, told for its towns. */
export function placesUrl(model: string): string {
  return `/api/forecast/${encodeURIComponent(model)}/places/`;
}

/**
 * One point out of a Forti model: a met.no locationforecast document, the
 * meteogram's input. Four decimals, as met.no asks of its own clients — about
 * ten metres, far finer than any model's grid — so two clicks a few pixels
 * apart share one cached answer.
 */
export function pointForecastUrl(model: string, lat: number, lon: number): string {
  return `/api/forecast/${encodeURIComponent(model)}/?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
}

export function edrCollectionUrl(source: Source): string {
  return `/api/edr/collections/${source.collection}/`;
}

/**
 * What every texture URL carries beyond its path: which step, and the token
 * that keys the reply.
 *
 * In one place because the two are a pair. A texture reply may be immutable for
 * a year, so a URL that named a step without its token would be cached against
 * a range or data it no longer matches (ADR 0021) — and the two addresses
 * below must never drift on that. `leading` goes first so each address keeps
 * the parameter order core's `addresses.py` writes.
 */
function stepParams(
  version: string,
  time: string,
  reftime: string | null,
  leading: Record<string, string> = {},
): URLSearchParams {
  const params = new URLSearchParams({ ...leading, time });
  if (reftime) params.set("reftime", reftime);
  params.set("v", version);
  return params;
}

/**
 * One variable's part of `v=`, as core writes it: what the texture is drawn
 * with, then which data it is drawn from (core #1080). Core lets a cache keep
 * the reply only where both name what was drawn, so without the data version —
 * an older core lists none — the token stands alone, as it did there.
 */
function textureVersion(render: string, data: string | undefined): string {
  return data ? `${render}-${data}` : render;
}

/**
 * The value-encoded texture of one variable at one step (ADR 0021), its `v=`
 * keyed by a render-config token and by `data`, the version of that step's
 * data (`Run.data_versions`).
 *
 * The token is the source listing's by default, which is the token of the
 * variable that listing is for. A *different* variable of the same source —
 * the pressure overlay's, drawn over whichever raster is selected — passes
 * its own, or its texture would be cached against another variable's range.
 */
export function encodedPreviewUrl(
  org: string,
  source: Source,
  variable: string,
  time: string,
  reftime: string | null,
  data?: string,
  version: string = source.version,
): string {
  const params = stepParams(textureVersion(version, data), time, reftime);
  return `/titiler/${org}/${source.catalog}/${source.collection}/${variable}/encoded-preview.png?${params}`;
}

/**
 * The two-band (u, v) texture of one step, for the particle layer (core's #593).
 *
 * Addressed on the *collection*, with the pair named in the query, because the
 * nginx gate decides visibility per collection and one decision has to cover
 * both components (ADR 0021's amendment). `v=` is each component's own render
 * token and data version, u's first, joined by a dot (core #1080). Where the
 * data versions are not both known it is the pair's joint token, which the
 * plugin mints from both ranges: that is what an older core keys the pair by.
 */
export function vectorPreviewUrl(
  org: string,
  source: Source,
  time: string,
  reftime: string | null,
  data: { u?: string; v?: string } = {},
): string {
  if (!source.u || !source.v) {
    throw new Error(`${source.slug} has no u and v pair to build a vector texture from`);
  }
  const version =
    source.u_version && source.v_version && data.u && data.v
      ? `${textureVersion(source.u_version, data.u)}.${textureVersion(source.v_version, data.v)}`
      : source.version;
  const params = stepParams(version, time, reftime, { u_variable: source.u, v_variable: source.v });
  return `/titiler/${org}/${source.catalog}/${source.collection}/vector-preview.png?${params}`;
}
