# web/

The user interface: Vite + Vue 3 + TypeScript, MapLibre GL, deck.gl + WeatherLayers GL.
It talks to GeoRiva over public HTTP routes only (core's ADR 0036) and is built
into `../src/georiva_forecast_viewer/static/forecast_viewer/` on release, where
`collectstatic` picks it up and nginx serves it at `/static/forecast_viewer/`.

## What it reads

| Need | Route |
|---|---|
| Quantities, sources, map config | `GET /api/forecast-viewer/` (the plugin) |
| Which runs are complete, which is latest, and which data each step holds, for its texture's `v=` | `GET /api/runs/<catalog>/<collection>/?variable=` |
| Each run's valid times, unit, and render contract (colour table, encoding curve, legend, unscale range) | `GET /api/edr/collections/<collection>/` |
| One step's value-encoded texture | `GET /titiler/<org>/<catalog>/<collection>/<variable>/encoded-preview.png?time=&reftime=` |
| One step's wind pair, as two bands | `GET /titiler/<org>/<catalog>/<collection>/vector-preview.png?u_variable=&v_variable=&time=&reftime=` |
| Which areas a run has, and each one's GeoJSON | `GET /api/display/<catalog>/<collection>/?reference_time=&variable=`, then the `url` it lists |

The quantity is the primary selection; the source list is the sources bound to
it (`src/state/selection.ts`). Only complete runs are offered, latest first
(`src/state/timeline.ts`). Textures load lazily per step; playback waits for
the current frame before advancing. The texture's own `X-Image-Bounds` and
`X-Image-Unscale` headers are what the layer is drawn with, since display
clipping (ADR 0038) can crop the image narrower than the collection's extent.

## Comparing models

Comparison mode ([`../docs/comparison-mode.md`](../docs/comparison-mode.md)) takes
the single view's place while it is on. `state/compare.ts` has the rules, pure;
`state/compareStore.ts` the choices, the loads and what each map shows;
`CompareMap.vue` draws one map and `map/together.ts` moves them as one. The single
view's store stands as it was left, and is handed the model, run and time on exit
(`openMoment`). `DayStrip.vue` serves both: it reads a `TimeBar`
(`state/timeBar.ts`), the single view's unless given another.

## Wind

The scalar raster and the wind particles are the same model, run and step,
from textures loaded independently (`MapView.vue`). A step counts as drawn only
when every texture on the map has settled, so playback never runs ahead of the
wind (or of the isobars, below).

The wind texture is two bands over one shared range, so the decoded `atan2` is
the direction in the source data. That is checked against the COGs rather than
by eye — a mirrored or transposed field still looks like weather — and the
result is recorded in [`../docs/wind-direction-check.md`](../docs/wind-direction-check.md),
with the script that produces it beside it. The note also says what the
components' configured range costs in direction precision, which is the one
thing an operator can get wrong here.

`map/particles.ts` sizes the particle budget, which is where a regional model
differs from a global one: WeatherLayers seeds particles across the *viewport*
and discards every one outside the layer's bounds, so a WRF domain covering a
tenth of the view would draw a tenth of the particles IFS does. The budget is
scaled by the share of the view the data covers, in powers of two so that
panning does not reallocate the layer's buffers and restart every trail. The
boost is capped, which bites only on a world view of a small domain — where a
trail is already several times the domain's width and the particles read as
dense regardless.

## Pressure

When the organisation names a pressure quantity, each source that binds it
carries `pressure: {variable, interval, to_hpa, version}` in the catalogue, and
the toolbar's Pressure button offers two switches: Isobars and Highs and lows.
Both start off and are remembered (`state/pressureSettings.ts`, through the same
`state/storage.ts` helper as the wind's). Either one fetches the pressure
variable's own encoded texture for the step; both draw from it.

The web stays unit-blind: `interval` already arrives in the texture's unit and
`to_hpa` is the one factor an H/L label needs, both minted by the plugin. They
are captured with the texture when it lands, so a frame is always drawn in its
own unit. The texture URL carries the pressure variable's `version`, not the
source's, which is the selected raster's.

The isobars are uniform hairlines, each coloured by its own pressure — blue
around deep lows, pale green (`#c6fbc4`) through the normal band, cream over
highs (`map/isobars.ts`, fixed rather than the operator's) — and the H/L
labels take the same colours over a faint dark halo. The pastels are designed for
rasters whose empty values are transparent or mid-tone; over a palette that
paints "nothing" opaque white, as a precipitation palette starting at white
does, they vanish, and the fix is that style's lowest stop (`#ffffff00`) or a
transparent under (core's #788). The rules that scale with the
domain live in `map/highlow.ts` — the H/L search radius (2000 km for a global
source, a quarter of a regional domain's shorter side) and the smoothing both
layers apply before finding lines and centres (a grid about a fifteenth of that
radius), so a WRF domain keeps its own detail while a global model's lines lose
the 8-bit stair-steps and the rings over high ground. Wind and isobars are
independent: switching one never switches the other.

## Overlays

The Overlays control, top right (on a phone, the first of the tools, opening a
sheet), holds what is drawn over the layer. Areas is its only one so far; wind
and pressure are still in the settings. It stands wherever *any* model has areas
over the quantity on screen, and says so when the current one does not. Another
overlay is a section in `OverlaySections.vue` and a count in the store's
`overlaysOn`.

Areas (`state/areas.ts`) are drawn only over the quantity they were made from.
One document covers one window, a day say, and is shown at every step after the
window's start up to its end. The raster under them may be a total since the run
began while they are of their window alone, so the period is always written with
them: in the panel, and in the key (`AreasKey.vue`) once the panel is closed,
under its button or, on a phone, above the time panel. The colour and name of
each level are its product's, as core's listing gives them. A run whose areas
are not made yet is drawn without them, says so, and is asked again every minute.

On or off, the set chosen, the levels switched off and how full the fill is are
remembered; the outlines are always whole. "Show … beneath" takes the layer
itself off the map, with its legend and its values, until areas are off, another
layer is picked or the page is loaded again.

The layer's own opacity (`state/layerOpacity.ts`) is the fader at the foot of
the layers: one level for every quantity, remembered, and never moved by areas.

## The basemap

One style of its own, in `src/map/basemap.ts`: flat neutral grey, no ocean
fill, nothing coloured, so every colour on screen belongs to the data. Vector
tiles and glyphs come from OpenFreeMap; the soft shadow in the water along
every shore is raster tiles of our own, rendered from Natural Earth by
`../tools/build_shore_shadow.py` into `public/shore-shadow/`, which is
gitignored and rendered per machine rather than committed — see
[`../docs/shore-shadow.md`](../docs/shore-shadow.md). Those two are the whole
of what this bundle fetches from outside GeoRiva, and a test in
`basemap.test.ts` fails on any third host appearing in the style.

## Layout

- Left rail (`Rail.vue`): the organisation's name, the scalar quantities with
  their icons (`ui/icons.ts`, the web's half of the plugin's `icons.json`).
- Toolbar (`Toolbar.vue`), above the model panel: zoom, the Wind and Pressure
  dropups — each disabled for a model with no such binding, one open at a time
  — and full screen.
- "Select model" (`ModelPanel.vue`), bottom right: the models bound to the
  selected quantity, each with its descriptor, and the run inside the same
  panel.
- Day strip (`DayStrip.vue`, `state/daystrip.ts`): one cell per UTC day of
  the run, the playhead at the step's hour of day, a floating label with the
  exact step, play and step buttons.
- Legend (`Legend.vue`, `ui/legend.ts`): core's own layout of the default style
  (EDR's `legend`), drawn as given — a stepped style as equal blocks, a
  continuous one along the encoding curve, the labels core picked, an arrow on
  a clamped end only — beside the unit. A stepped legend's labels thin where the
  pill is too narrow for them, as core's `legend.js` thins them.
- Raster (`MapView.vue`, `map/colourTable.ts`): each code coloured from EDR's
  `colour_table`, the table Titiler colours tiles with, under an identity
  unscale; values under place names decoded through EDR's `encoding` curve.

### On a phone

`ui/layout.ts` alone says which layout a page is in: **desktop**, **upright**
(720px wide or less) or **sideways** (a touch screen in landscape, 500px tall
or less, so a short desktop window is not one). `App.vue` puts it on the page
as a class, and the phone's half of `style.css` hangs off that class; there is
no media query for it anywhere else.

- `PhoneChrome.vue` is everything over the map: the layer along the
  top, with settings and reset view in the other corner; the legend standing on the map (`PhoneLegend.vue`); and one card along the
  bottom in two rows: play, the step and the model with its run, then the days
  between the two step buttons. All of it keeps clear of a notch and
  of the swipe bar.
- One choice is open at a time (`ui/sheet.ts`), and a tap on the map closes it.
  The layers drop from their own button; the models and the settings, being
  longer, open in a sheet (`PhoneSheet.vue`) from the bottom, or at the right
  held sideways. The model's sheet holds its runs as well (`RunChips.vue`).
- The lists are the desktop's own: `LayerList.vue`, `ModelList.vue` and
  `SettingsSections.vue` are each used by both.
- Zoom buttons and full screen are left out on purpose: a phone is pinched, and
  Safari on iPhone has no full screen to offer.

There is no hover readout. One was built and taken out again; what it was
built on is still here, and the next section says why.

## Reading a value at a point

`map/sample.ts` and `map/wind.ts` can say what the data is at a place.
`sample.ts` feeds two things: the value under each town's name, and the hover
readout — under a mouse, a small pointed tooltip with the active layer's value
and unit at the cursor (`map/readout.ts`), never in Weather and never for
touch. The readout is the second attempt at #4's, and keeps to that issue's
note: one number and its unit, with the model and step left to the rest of the
screen. `wind.ts` has no caller yet.

A value at a point needs no request of its own: the pixels were
fetched to draw the frame and they carry values rather than colours (ADR 0021),
so `sample.ts` takes the nearest pixel of the texture already on screen and
unscales it with the same expression the layer's shader uses — which is what
makes a number agree with the colour drawn over it. `wind.ts` turns a u/v pair
into a speed and a bearing in the convention `docs/wind-direction-check.md`
checked against both models' source data: degrees clockwise from north, naming
where the wind comes from.

Three things any caller has to handle. The encoder clamps to the variable's
range, so the bottom code is everything at or below its minimum and the top
code everything at or above its maximum: `readScalar` says `below` or `above`
there rather than a number the forecast never made (a dry cell read as the
0.5 mm a rain range starts at), unless the range starts at zero, where the
bottom code is zero. Alpha below full means the texture has no
value there — a nodata cell, outside a regional domain, outside a display clip
(ADR 0038) — and a sample cannot tell that from a texture that has not loaded,
so a UI showing a reading has to say which of the two it means. And a texture
pixel is 8 bits, so the value is quantised: one step is the variable's
configured range over 255, half a degree for a −60…60 °C range, with the wind's
own cost worked through in `docs/wind-direction-check.md`. The decode lands on
the bottom of a pixel's step, as the shader does, which is what keeps it
consistent with the colour it would be explaining.

## Development

```
npm install
npm run dev        # http://localhost:5173/static/forecast_viewer/
npm test           # vitest, the pure modules
npm run typecheck  # vue-tsc
npm run lint       # eslint; --fix with `npm run lint:fix`
npm run build      # into the plugin's static folder
```

CI runs all of these on every pull request (`../.github/workflows/ci.yml`), so
`npm ci && npm run lint && npm run typecheck && npm test && npm run build` is
the whole gate. The build is in it because a bundle that does not build would
otherwise be found for the first time during a release; `vite build` also
catches what `vue-tsc` cannot, such as an import that type-checks but has no
runtime module behind it. On a pull request the output is thrown away.

`eslint.config.js` is deliberately thin. `vue-tsc` already holds this code to
a strict TypeScript contract, and `eslint-plugin-vue`'s recommended tiers are
mostly template formatting that no formatter here applies — so the config
takes the plugin's `essential` tier plus a few correctness rules, and `lint`
runs with `--max-warnings 0`. Nothing it reports can be ignored, which is the
point of not loading it with warnings in the first place.

`npm run build` writes into `../src/georiva_forecast_viewer/static/forecast_viewer/`,
which is gitignored: the bundle is committed once per release by the release
workflow, never by hand. See the root README.

`npm run dev` proxies `/api` and `/titiler` to the local GeoRiva stack under
one organisation's host. Copy `.env.example` to `.env` to point it at another
organisation.

## Versions that matter

- `maplibre-gl` is 6.x, with `@deck.gl/maplibre`'s `MapLibreOverlay` — not
  `@deck.gl/mapbox`'s `MapboxOverlay`, which is what pinned this to 5.x before.
  `MapboxOverlay` reads `map.transform`, which MapLibre 6 removed, and its
  interleaved layer silently never draws; `MapLibreOverlay` uses MapLibre's
  public API and declares `^4.5.1 || ^5 || ^6`. The move off 5.x was forced:
  GHSA-jrc7-96c5-q579 is a critical XSS with no 5.x patch (see below).
- MapLibre 6 is ESM-only with no default export, so the import is
  `import * as maplibregl`, and every bundler needs one `setWorkerUrl()` call —
  the worker is loaded from a real URL that Vite's module graph cannot resolve
  from `import.meta.url`.
- `weatherlayers-gl` is dual-licensed (MPL-2.0 or its own terms); the MPL
  option is what this bundle uses.
- `package.json` carries one `overrides` entry, `minimatch: ^11.0.4`, which
  package.json has no way to explain itself. The eslint tree arrives with
  `minimatch` 10.x through both `@eslint/config-array` and
  `@typescript-eslint/typescript-estree`, and every 10.x is subject to
  GHSA-g3hv-75wg-m249 — a ReDoS via glob-parts amplification. It is
  dev-only and `npm audit`'s own suggested fix was to downgrade eslint a major
  version, so the override is the smaller change: eleven moderate advisories
  to none, with nothing in either package's own range against 11.x.

### GHSA-jrc7-96c5-q579

`DOM.sanitize()` in `maplibre-gl` skipped an attribute when stripping two
dangerous ones in a row, because it mutated a live `NamedNodeMap` while
iterating it. The surviving attribute executes when the attribution control
writes it into `innerHTML` — zero-click XSS from a style's attribution string.

That reaches this viewer: a basemap is whatever URL an operator puts in
*Forecast viewer settings*, and its attribution is rendered on every map. It
is fixed in 6.4.1 and nothing in the 5.x line was patched, which is why the
MapLibre 6 move happened as a security fix rather than on its own schedule.
