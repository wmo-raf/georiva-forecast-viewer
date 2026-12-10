import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Catalogue } from "../api/types";
import { linkedSelection, NO_LINK, PARAMS, readDeepLink } from "./deepLink";
import { railView, WEATHER } from "./weather";

const ifs = { slug: "ifs", name: "ECMWF IFS", catalog: "models", collection: "ecmwf-ifs", version: "v1", descriptor: "", symbols_model: "" };
const wrf = { slug: "wrf", name: "KMD WRF", catalog: "models", collection: "wrf-3km", version: "v2", descriptor: "", symbols_model: "" };
const entryOf = ({ version: _version, ...weatherSource }: typeof ifs) => weatherSource;
const entry = ({ slug, name, descriptor }: { slug: string; name: string; descriptor: string }) => ({ slug, name, descriptor });

/** WRF first; IFS draws Weather, temperature and rainfall, WRF temperature only. Both bind wind. */
const catalogue: Catalogue = {
  config: { org: "kmd", org_name: "KMD", default_view: { center: [20, 0], zoom: 3 }, shore_shadow: false },
  weather: { label: "Weather", opens: true, sources: [entryOf(ifs)] },
  sources: [entry(wrf), entry(ifs)],
  quantities: [
    {
      slug: "t2m",
      name: "2 m temperature",
      kind: "scalar",
      icon: "",
      decimals: 0,
      sources: [
        { ...wrf, variable: "t2" },
        { ...ifs, variable: "t2m" },
      ],
    },
    { slug: "tp", name: "Rainfall", kind: "scalar", icon: "", decimals: 0, sources: [{ ...ifs, variable: "tp" }] },
    {
      slug: "wind10",
      name: "Wind",
      kind: "vector",
      icon: "",
      decimals: 0,
      sources: [
        { ...wrf, variable: "", u: "u10", v: "v10" },
        { ...ifs, variable: "", u: "10u", v: "10v" },
      ],
    },
  ],
};

const view = railView(catalogue);

describe("the link's names are the plugin's", () => {
  it("reads the names links.py writes (deep_link.json)", () => {
    const shared = JSON.parse(
      readFileSync(resolve(__dirname, "../../../src/georiva_forecast_viewer/deep_link.json"), "utf-8"),
    );
    expect(PARAMS).toEqual(shared);
  });
});

describe("reading a link", () => {
  it("reads a model and a quantity", () => {
    expect(readDeepLink("?source=ifs&quantity=tp")).toEqual({ source: "ifs", quantity: "tp", wind: false });
  });

  it("reads a request for the wind overlay", () => {
    expect(readDeepLink("?source=wrf&overlay=wind")).toEqual({ source: "wrf", quantity: null, wind: true });
  });

  it("finds no link in an address without one, and ignores what it does not know", () => {
    expect(readDeepLink("")).toEqual(NO_LINK);
    expect(readDeepLink("?overlay=pressure&utm_source=x")).toEqual(NO_LINK);
  });
});

describe("where a link opens", () => {
  it("opens on the model and quantity it names", () => {
    expect(linkedSelection(view, readDeepLink("?source=ifs&quantity=tp"))).toEqual({ quantity: "tp", source: "ifs" });
  });

  it("opens a wind link on the model's first raster layer, not on Weather, which draws no wind", () => {
    expect(linkedSelection(view, readDeepLink("?source=ifs&overlay=wind"))).toEqual({ quantity: "t2m", source: "ifs" });
  });

  it("opens on the model's first raster layer when it does not draw the quantity named", () => {
    expect(linkedSelection(view, readDeepLink("?source=wrf&quantity=tp"))).toEqual({ quantity: "t2m", source: "wrf" });
  });

  it("names nothing when the model is not one this visitor is offered", () => {
    expect(linkedSelection(view, readDeepLink("?source=gone&quantity=tp"))).toBeNull();
    expect(linkedSelection(view, NO_LINK)).toBeNull();
  });

  it("may open on Weather when the link names it", () => {
    expect(linkedSelection(view, readDeepLink(`?source=ifs&quantity=${WEATHER}`))).toEqual({ quantity: WEATHER, source: "ifs" });
  });
});
