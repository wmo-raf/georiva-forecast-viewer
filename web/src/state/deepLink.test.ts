import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Catalogue } from "../api/types";
import { linkedMoment, linkedSelection, NO_LINK, PARAMS, readDeepLink, writeDeepLink } from "./deepLink";
import type { Timeline } from "./timeline";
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
    expect(readDeepLink("?source=ifs&quantity=tp")).toEqual({
      source: "ifs",
      quantity: "tp",
      wind: false,
      run: null,
      time: null,
    });
  });

  it("reads a request for the wind overlay", () => {
    expect(readDeepLink("?source=wrf&overlay=wind")).toEqual({
      source: "wrf",
      quantity: null,
      wind: true,
      run: null,
      time: null,
    });
  });

  it("reads the run and step on screen where the link was drawn (core #958)", () => {
    const link = readDeepLink("?source=ifs&quantity=tp&run=2026-03-01T06:00:00Z&time=2026-03-01T12:00:00Z");
    expect(link.run).toBe("2026-03-01T06:00:00Z");
    expect(link.time).toBe("2026-03-01T12:00:00Z");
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

describe("writing the view to the address", () => {
  it("writes the model and layer on screen, which a link reads back", () => {
    expect(writeDeepLink("", { source: "ifs", quantity: "tp", wind: false })).toBe("?source=ifs&quantity=tp");
    expect(readDeepLink(writeDeepLink("", { source: "ifs", quantity: "tp", wind: false }))).toEqual({
      source: "ifs",
      quantity: "tp",
      wind: false,
      run: null,
      time: null,
    });
  });

  it("asks for the wind overlay while wind is drawn, and stops asking once it is not", () => {
    const drawn = writeDeepLink("", { source: "wrf", quantity: "t2m", wind: true });
    expect(drawn).toBe("?source=wrf&quantity=t2m&overlay=wind");
    expect(readDeepLink(drawn).wind).toBe(true);
    expect(writeDeepLink(drawn, { source: "wrf", quantity: "t2m", wind: false })).toBe("?source=wrf&quantity=t2m");
  });

  it("replaces where the visitor arrived with where they are, and keeps what it does not know", () => {
    expect(writeDeepLink("?utm_source=x&source=gone&quantity=tp", { source: "ifs", quantity: "t2m", wind: false })).toBe(
      "?utm_source=x&source=ifs&quantity=t2m",
    );
    expect(writeDeepLink("?overlay=pressure", { source: "ifs", quantity: "t2m", wind: false })).toBe(
      "?overlay=pressure&source=ifs&quantity=t2m",
    );
    const both = writeDeepLink("?overlay=pressure", { source: "ifs", quantity: "t2m", wind: true });
    expect(both).toBe("?overlay=pressure&source=ifs&quantity=t2m&overlay=wind");
    expect(readDeepLink(both).wind).toBe(true);
    expect(writeDeepLink(both, { source: "ifs", quantity: "t2m", wind: false })).toBe(
      "?overlay=pressure&source=ifs&quantity=t2m",
    );
  });

  it("opens a written view where it was written, Weather included", () => {
    for (const selection of [{ quantity: "tp", source: "ifs" }, { quantity: WEATHER, source: "ifs" }, { quantity: "t2m", source: "wrf" }]) {
      expect(linkedSelection(view, readDeepLink(writeDeepLink("", { ...selection, wind: false })))).toEqual(selection);
    }
  });

  it("writes Weather's colon as it is, and still reads one a link escaped", () => {
    expect(writeDeepLink("", { source: "ifs", quantity: WEATHER, wind: false })).toBe("?source=ifs&quantity=:weather");
    expect(readDeepLink("?source=ifs&quantity=%3Aweather").quantity).toBe(WEATHER);
  });
});

/** Two complete runs, newest first, as `buildTimeline` offers them; the runs route writes `+00:00`. */
const timeline: Timeline = {
  runs: [
    { reference_time: "2026-03-01T06:00:00+00:00", valid_times: ["2026-03-01T06:00:00+00:00", "2026-03-01T12:00:00+00:00"] },
    { reference_time: "2026-03-01T00:00:00+00:00", valid_times: ["2026-03-01T00:00:00+00:00", "2026-03-01T06:00:00+00:00"] },
  ],
  selected: "2026-03-01T06:00:00+00:00",
};

const at = (query: string) => linkedMoment(timeline, readDeepLink(`?source=ifs&quantity=tp&${query}`));

describe("when a link opens (core #958)", () => {
  it("opens the run and step it names, however the instant is written", () => {
    expect(at("run=2026-03-01T00:00:00Z&time=2026-03-01T06:00:00Z")).toEqual({ run: "2026-03-01T00:00:00+00:00", step: 1 });
  });

  it("opens a run it names at its first step when no time is named, or one the run does not hold", () => {
    expect(at("run=2026-03-01T00:00:00Z")).toEqual({ run: "2026-03-01T00:00:00+00:00", step: 0 });
    expect(at("run=2026-03-01T00:00:00Z&time=2026-03-04T00:00:00Z")).toEqual({ run: "2026-03-01T00:00:00+00:00", step: 0 });
  });

  it("opens a time alone in the run the viewer opens on", () => {
    expect(at("time=2026-03-01T12:00:00Z")).toEqual({ run: "2026-03-01T06:00:00+00:00", step: 1 });
  });

  it("names nothing for a run the viewer does not offer: incomplete, aged out, or not a time", () => {
    expect(at("run=2026-03-01T12:00:00Z&time=2026-03-01T12:00:00Z")).toBeNull();
    expect(at("run=yesterday")).toBeNull();
    expect(at("")).toBeNull();
  });
});

describe("the run and step in the address (#53)", () => {
  const arrived = "?source=ifs&quantity=tp&run=2026-03-01T00:00:00Z&time=2026-03-01T06:00:00Z";
  const on = { source: "ifs", quantity: "tp", wind: false };

  it("writes the run and step on screen, in UTC, which a link reads back", () => {
    const written = writeDeepLink("?source=ifs&quantity=tp", {
      ...on,
      run: "2026-03-01T00:00:00+00:00",
      time: "2026-03-01T06:00:00+00:00",
    });
    expect(written).toBe(arrived);
    expect(at(written.slice(1))).toEqual({ run: "2026-03-01T00:00:00+00:00", step: 1 });
  });

  it("follows the view as it steps and changes run", () => {
    const stepped = { ...on, run: "2026-03-01T00:00:00+00:00", time: "2026-03-01T00:00:00+00:00" };
    expect(writeDeepLink(arrived, stepped)).toBe("?source=ifs&quantity=tp&run=2026-03-01T00:00:00Z&time=2026-03-01T00:00:00Z");
    const moved = { ...on, run: "2026-03-01T06:00:00+00:00", time: "2026-03-01T12:00:00+00:00" };
    expect(writeDeepLink(arrived, moved)).toBe("?source=ifs&quantity=tp&run=2026-03-01T06:00:00Z&time=2026-03-01T12:00:00Z");
  });

  it("keeps what the address holds while the view's run and step are not yet known", () => {
    expect(writeDeepLink(arrived, { ...on, run: null, time: null })).toBe(arrived);
    expect(writeDeepLink(arrived, on)).toBe(arrived);
  });

  it("writes a time the runs route spells with milliseconds or an offset as the same instant", () => {
    const written = writeDeepLink("", { ...on, run: "2026-03-01T03:00:00.000+03:00", time: "2026-03-01T06:00:00.000Z" });
    expect(written).toBe("?source=ifs&quantity=tp&run=2026-03-01T00:00:00Z&time=2026-03-01T06:00:00Z");
  });
});
