import { describe, expect, it } from "vitest";
import type { Catalogue } from "../api/types";
import { initialSelection, models, selectQuantity, selectSource, sourcesFor, tagFor } from "./selection";

const ifs = { slug: "ifs", name: "ECMWF IFS", catalog: "models", collection: "ecmwf-ifs", version: "v1", descriptor: "", symbols_model: "" };
const wrf = { slug: "wrf", name: "KMD WRF", catalog: "models", collection: "wrf-3km", version: "v2", descriptor: "", symbols_model: "" };
const gfs = { slug: "gfs", name: "GFS", catalog: "models", collection: "gfs", version: "v3", descriptor: "", symbols_model: "" };

const entry = ({ slug, name, descriptor }: { slug: string; name: string; descriptor: string }) => ({ slug, name, descriptor });

/**
 * The operator ranks WRF first, though the first quantity lists IFS first: a
 * quantity lists its sources in source order, and WRF does not bind it.
 */
const catalogue: Catalogue = {
  config: { org: "kmd", org_name: "KMD", default_view: { center: [20, 0], zoom: 3 }, shore_shadow: false },
  weather: { label: "Weather", opens: false, sources: [] },
  sources: [entry(wrf), entry(ifs), entry(gfs), { slug: "idle", name: "Idle", descriptor: "" }],
  quantities: [
    { slug: "rh", name: "Humidity", kind: "scalar", icon: "", decimals: 0, sources: [{ ...ifs, variable: "r2" }] },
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
    {
      slug: "tp",
      name: "Rainfall",
      kind: "scalar",
      icon: "",
      decimals: 0,
      sources: [
        { ...ifs, variable: "tp" },
        { ...gfs, variable: "apcp" },
      ],
    },
  ],
};

describe("the model is the primary selection", () => {
  it("offers every model with something to draw, in the operator's order", () => {
    expect(models(catalogue).map((m) => m.slug)).toEqual(["wrf", "ifs", "gfs"]);
  });

  it("opens on the operator's first model and its first quantity", () => {
    expect(initialSelection(catalogue)).toEqual({ quantity: "t2m", source: "wrf" });
  });

  it("has no selection when the catalogue is empty", () => {
    expect(initialSelection({ ...catalogue, quantities: [] })).toBeNull();
  });

  it("still lists a quantity's own sources, in source order", () => {
    expect(sourcesFor(catalogue, "tp").map((s) => s.slug)).toEqual(["ifs", "gfs"]);
  });
});

describe("tagging the quantities the model cannot draw", () => {
  const onWrf = { quantity: "t2m", source: "wrf" };

  it("leaves a quantity the current model draws untagged", () => {
    expect(tagFor(catalogue, onWrf, "t2m")).toBeNull();
  });

  it("names the first model, in the operator's order, that draws it", () => {
    expect(tagFor(catalogue, onWrf, "rh")).toBe("ECMWF IFS");
    expect(tagFor(catalogue, onWrf, "tp")).toBe("ECMWF IFS");
  });

  it("relabels as the model changes", () => {
    const onGfs = { quantity: "tp", source: "gfs" };
    expect(tagFor(catalogue, onGfs, "tp")).toBeNull();
    expect(tagFor(catalogue, onGfs, "t2m")).toBe("KMD WRF");
    expect(tagFor(catalogue, onGfs, "rh")).toBe("ECMWF IFS");
  });
});

describe("picking a quantity", () => {
  it("keeps the model when it draws the quantity", () => {
    expect(selectQuantity(catalogue, { quantity: "t2m", source: "ifs" }, "tp")).toEqual({ quantity: "tp", source: "ifs" });
  });

  it("moves to the model its tag names otherwise", () => {
    const onWrf = { quantity: "t2m", source: "wrf" };
    expect(selectQuantity(catalogue, onWrf, "rh")).toEqual({ quantity: "rh", source: "ifs" });
    expect(selectQuantity(catalogue, onWrf, "tp").source).toBe("ifs");
  });

  it("ignores a quantity nothing draws", () => {
    const state = { quantity: "t2m", source: "wrf" };
    expect(selectQuantity(catalogue, state, "nothing")).toEqual(state);
  });
});

describe("picking a model", () => {
  it("keeps the quantity when the model draws it", () => {
    expect(selectSource(catalogue, { quantity: "t2m", source: "wrf" }, "ifs")).toEqual({ quantity: "t2m", source: "ifs" });
  });

  it("moves to the model's first quantity when it cannot draw the one on the map", () => {
    expect(selectSource(catalogue, { quantity: "rh", source: "ifs" }, "wrf")).toEqual({ quantity: "t2m", source: "wrf" });
    expect(selectSource(catalogue, { quantity: "t2m", source: "wrf" }, "gfs")).toEqual({ quantity: "tp", source: "gfs" });
  });

  it("ignores a model with nothing to draw", () => {
    const state = { quantity: "t2m", source: "wrf" };
    expect(selectSource(catalogue, state, "idle")).toEqual(state);
  });
});
