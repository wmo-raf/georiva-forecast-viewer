# georiva-forecast-viewer

The first GeoRiva app (core's ADR 0036): a forecast viewer where a user switches
between models, picks a run and steps through lead times on a full-screen map.
A met service can show its own WRF run next to global models, on its own
infrastructure. PRD: wmo-raf/georiva#594.

```
GET /api/forecast-viewer/     # the quantities and sources this caller may see, plus the map config
```

## Layout

```
georiva-forecast-viewer/
├── pyproject.toml
├── docs/                          # comparison mode, and notes on checks that need a running stack
├── tools/                         # one-off renderers, run by hand; output is never committed
├── src/georiva_forecast_viewer/   # the plugin: models, admin, the catalogue route
│   ├── shore_shadow.py            # …and the basemap's tile renderer, with
│   │   pyramid.py                 #   the pyramid around it: `georiva
│   │                              #   render_shore_shadow` on a server, the
│   │                              #   tools/ script in development
│   └── static/forecast_viewer/    # the built web bundle, committed on release
└── web/                           # the user interface source (Vite + Vue 3 + TypeScript)
    └── public/shore-shadow/       # the basemap's shore-shadow tiles, ours
```

The repo root is the plugin, as the plugin installer requires. `web/` is built
into the plugin's static folder on release, so one install through
`deploy/plugins.toml` brings both halves: `collectstatic` collects the bundle
and nginx serves it from `/static/forecast_viewer/`. The bundle never runs in
GeoRiva's process and talks to it over public HTTP routes only.

## What the operator declares

- **Quantity** — the shared thing a user picks: "2 m temperature", "10 m wind".
  Scalar (one variable) or vector (a u/v pair), with an icon from the curated
  set in `icons.json`. Per organisation. Tick **Total since run start** when its
  values add up from the start of each run, as rainfall often does: models are
  then compared from one start time ([`docs/comparison-mode.md`](docs/comparison-mode.md)).
- **Source** — one model the viewer can show: one collection, with a name, a
  short descriptor ("9 km") and an order. Owned through its collection.
  The collection is chosen first and is fixed once the source is made; everything
  below is then chosen from what it holds.
  Optionally a **weather symbols model**: the slug of a `georiva-publisher-forti`
  model whose town forecasts (`/api/forecast/<model>/places/`) the Weather layer
  draws. The page offers the models in the public list, `/api/forecast/`, the one
  made from this source's collection first and marked; nothing is filled in
  unasked, and any name can be typed.
- **Binding** — which of a source's variables *is* a quantity. IFS `t2m` and
  WRF `t2` are one quantity through two bindings; IFS `10u`/`10v` and WRF
  `u10`/`v10` are one wind.
- **Area set** — areas above or below thresholds, made from a source by one of
  core's derived products ("24 h rain" above 10, 25 and 50 mm), with the name
  users see. Only areas made straight from the source's own collection are
  offered. Which quantity they show over is not a choice: it is the one bound to
  the variable their product reads. A set in a private collection shows only to
  those who may see that collection.
- **Settings** — the opening view, per organisation: a centre and zoom, one or
  more countries (the map fits the area covering them all, from GADM's extents),
  or a box typed in as west, south, east, north. The server turns countries into
  their box, so `default_view` is either `{"center", "zoom"}` or `{"bounds"}`.
  The toolbar's reset button takes the map back there. Not the basemap: the viewer
  ships its own style (`web/src/map/basemap.ts`) in two built-in palettes, and
  neither can be replaced. **Grey**, a flat neutral grey with no ocean fill,
  chosen to carry value-encoded rasters and white wind trails, is what the
  rasters open on; **Light**, core's light colours with the ocean filled, is
  what Weather opens on. Users switch from the toolbar, and the choice is
  remembered for each kind of layer. Land and sea being the same grey, the only
  thing separating them is a coastline and the soft shadow in the water beside
  it — raster tiles rendered from Natural Earth and shipped inside the bundle
  ([`docs/shore-shadow.md`](docs/shore-shadow.md)). Everything the viewer draws
  comes from GeoRiva or OpenFreeMap; no other host is reached.
- **Pressure overlay** — also a setting: which scalar quantity is mean sea level
  pressure, and the isobar interval in hPa (4 by default, the synoptic
  convention; 2 suits the tropics). It is drawn as isobars and highs/lows over
  *any* raster, the
  way wind is, from each source's own binding of that quantity; the quantity
  stays in the rail as an ordinary raster too. Every variable bound to it must
  be stored in a pressure unit — the setting and the binding both refuse one
  that is not. Users switch isobars and highs/lows on from the toolbar; both
  start off.

- **Weather layer** — Yr weather symbols over the towns (NRK's icons, CC BY 4.0,
  credited on the map) and nothing else: no raster, no wind, no pressure. Not a
  quantity: it is always first in the rail, set apart by a rule, whenever a
  visible source has a weather symbols model, and it steps through that model's
  latest run alone. Its name ("Weather" by default) and whether the viewer opens
  on it (yes by default) are settings.

Admin: *Forecast viewer → Quantities / Sources* (bindings and area sets inline on a source),
and *Settings → Forecast viewer settings*.

## What the route returns

```json
{
  "config": {"org": "kmd", "org_name": "KMD", "default_view": {"center": [20.0, 0.0], "zoom": 3.0}},
  // or, opening on countries or a box: "default_view": {"bounds": [29.57, -4.72, 41.93, 5.06]}
  "quantities": [
    {"slug": "t2m", "name": "2 m temperature", "kind": "scalar", "sources": [
      {"slug": "ifs", "name": "ECMWF IFS", "catalog": "models", "collection": "ecmwf-ifs", "variable": "t2m",
       "symbols_model": "ecmwf-ifs",
       "pressure": {"variable": "msl", "interval": 400.0, "to_hpa": 0.01, "version": "…"}},
      {"slug": "wrf", "name": "KMD WRF", "catalog": "models", "collection": "wrf-3km", "variable": "t2"}
    ]},
    {"slug": "wind10", "name": "10 m wind", "kind": "vector", "sources": [
      {"slug": "ifs", "name": "ECMWF IFS", "catalog": "models", "collection": "ecmwf-ifs", "u": "10u", "v": "10v"}
    ]}
  ]
}
```

Each quantity also has `total_since_run_start`, true when the operator says its
values add up from the start of each run.

A source on a collection the caller may not see is absent, not forbidden
(core's ADR 0014): `public` for anyone, `private` for members of the
organisation, `internal` for nobody. A quantity with no visible source is
absent with it. Runs, lead times and render hints are not here: the web reads
them from core's `/api/runs/…` and `/api/edr/collections/…` routes.

The map is drawn as core draws it, from each variable's render contract in
EDR's `x-georiva`: the raster coloured code by code from `colour_table` (the
table Titiler colours tiles with), values decoded through `encoding`'s curve,
and the legend laid out as `legend` says. **This needs GeoRiva core 0.5.0 or
later.** An older core describes a variable by its stops alone; the viewer then
says so in place of the raster rather than draw it some other way.

Each layer's timeline is its own variable's steps, read from `/api/runs/…` with
`?variable=<slug>` (an accumulation has no step 0). **This needs GeoRiva core
`main` at or after `fe7cc86` (#898)**; core has no tagged release with it yet.
An older core has no such filter, and the viewer does not fall back.

That listing also says which data each step holds (`data_versions`, core #1080).
A texture's `v=` is the variable's render-config token (`version` above) and the
step's data version, `{token}-{data version}`; the wind's is one such part for u
and one for v, joined by a dot, from the binding's `u_version` and `v_version`.
Core lets caches keep a texture only under exactly that, and a corrected step has
another version, so it is fetched again. Against a core that lists no data
versions the token stands alone (for wind, `version`, the pair's joint one), and
the viewer draws as before.

`pressure` rides on every listing of a source that binds the organisation's
pressure quantity, and is absent otherwise. The web stays unit-blind:
`interval` is already in the texture's unit (here msl is stored in Pa, so 4 hPa
is 400), `to_hpa` is the one factor an H/L label needs, and `version` is the
pressure variable's own render-config token, which its texture's `v=` opens with. A variable
whose unit stops being a pressure after it was bound (a unit is core's to edit)
drops the overlay for that source with a logged warning; the route still
answers.

`areas` is on a source's listing under one quantity, the one its area sets were
made from, and absent where there are none to show:
`[{"name": "24 h rain", "catalog": "…", "collection": "…", "variable": "…"}]`.
Which areas a run has, the window each covers and where its GeoJSON is come from
core's `/api/display/<catalog>/<collection>/?reference_time=`. **This needs
GeoRiva core `main` at or after wmo-raf/georiva#1117**; on an older core a source's
admin page fails, and so does the catalogue once a set exists.

`weather` carries the layer's `label`, whether it `opens` the viewer, and its
`sources` — the visible sources with a symbols model, in source order, each
with `slug`, `name`, `descriptor`, `catalog`, `collection` and `symbols_model`.
`symbols_model` is also on every source listing, blank when none is set. It is the
operator's word, not discovered: a blank one means no symbols for that source, so
the admin page suggests a model and never sets one. A `georiva-publisher-forti` that
does not say which collection each model is made from has its models offered unmarked.

## Development

Clone under core's `dev-plugins/` and it is bind-mounted and discovered.

```
make test      # core's `just test georiva_forecast_viewer`, inside the dev stack
make format    # ruff, pinned to core's version
make lint
```

The web half lives in `web/` and has its own README: `npm run dev` there serves
it against the local stack, proxied under one organisation's host.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and on main:

| Job | What it runs |
|---|---|
| Lint (ruff) | `make lint` — the same pinned ruff `make format` applies |
| Web | `npm ci`, then `lint` (eslint), `typecheck` (vue-tsc), `test` (vitest) and `build` |
| Plugin tests | the Django suite, inside the published core image |

The plugin suite runs against `ghcr.io/wmo-raf/georiva:main` — the image
servers run — with the repo bind-mounted where core discovers plugins, so no
part of core is rebuilt here. Tracking `main` means a core change that breaks
this plugin shows up on the next pull request rather than on a server; when
that happens the fix belongs in core, and the `GEORIVA_IMAGE` value at the top
of the workflow is pinned to a release tag only to keep a branch alive for an
older core.

The web bundle is built on every pull request and thrown away. Only a release
commits it.

## Releasing

The installer (core's ADR 0035) does `git clone --depth 1 --branch <tag>`, runs
no hooks and has no node: **whatever is committed at the tag is what a server
gets**, so the built bundle has to be in the tree the tag points at. It is not
on main, where a minified bundle would make every diff unreadable. Each tag is
main's tip plus one commit holding the bundle:

```
main:  … ── A ── B (tip)
                   ╲
                    C ← v0.2.0   (B's tree + static/forecast_viewer/)
```

To cut a release:

1. On a branch, bump the version in **both** `pyproject.toml` and
   `georiva_plugin_info.json`, and merge it to main. The release workflow
   checks the two against the tag and refuses a release where they disagree —
   the version is a reviewed commit, not something CI writes on its way past.
2. Run the **Release** workflow from the Actions tab (`workflow_dispatch`) with
   the version, including the `v` — `v0.2.0`. It only runs from main.

It refuses to start unless CI is green for the commit it would release, re-runs
the web checks, builds the bundle, commits it to a detached commit on main's
tip, and then — before pushing anything — clones its own local tag the way the
installer would and runs `collectstatic` in the core image, failing if
`/static/forecast_viewer/index.html` does not come out of it. Only then is the
tag pushed and a GitHub release opened with the manifest entry below. A tag is
never moved or rebuilt: to fix a bad release, bump the version and cut another
one, because a server pins a tag and is entitled to have it keep meaning one
tree.

It releases **main's tip at the moment you dispatch it**, which is not
necessarily the commit that bumped the version — anything merged in between
ships too. The release notes name the exact source commit for that reason.

A site installs it through `deploy/plugins.toml`:

```toml
[[plugins]]
name = "georiva-forecast-viewer"
git = "https://github.com/wmo-raf/georiva-forecast-viewer.git"
tag = "v0.2.0"
```

The table header is `[[plugins]]`, plural. Core's `parse_plugins_toml.py` reads
the `plugins` key and nothing else, and a manifest that spells it `[[plugin]]`
parses fine, installs nothing and exits 0 — the failure is a viewer that never
appears, with no error anywhere to say why.

`collectstatic` then collects `static/forecast_viewer/` from the installed app
and nginx serves the viewer from `/static/forecast_viewer/`.

Building locally is how you check the bundle before releasing it
(`cd web && npm run build`); the output is gitignored, so there is nothing to
undo afterwards and no way to commit it to main by accident.
