import { describe, expect, it } from "vitest";
import { catalogueUrl, edrCollectionUrl, encodedPreviewUrl, pointForecastUrl, runsUrl, vectorPreviewUrl } from "./addresses";

const source = {
  slug: "ifs",
  name: "ECMWF IFS",
  catalog: "models",
  collection: "ecmwf-ifs",
  variable: "t2m",
  descriptor: "",
  symbols_model: "",
  version: "ab12cd34",
};

const wind = { ...source, variable: undefined, u: "10u", v: "10v", version: "ef56ab78" };

describe("every address the viewer asks GeoRiva for", () => {
  it("the catalogue", () => {
    expect(catalogueUrl()).toBe("/api/forecast-viewer/");
  });

  it("one point out of a Forti model, at four decimals (about 10 m), so nearby clicks share a cached answer", () => {
    expect(pointForecastUrl("ecmwf-ifs", -1.286389, 36.817223)).toBe("/api/forecast/ecmwf-ifs/?lat=-1.2864&lon=36.8172");
  });

  it("one variable's runs and its own steps, at the route's maximum for times (core #896)", () => {
    // valid_times is spelled out though core #896 implies it: a core older than
    // that ignores `variable`, and still answers with each run's own times.
    expect(runsUrl(source, "t2m")).toBe("/api/runs/models/ecmwf-ifs/?variable=t2m&valid_times=1&limit=20");
  });

  it("a variable slug is encoded", () => {
    expect(runsUrl(source, "tp run/total")).toBe("/api/runs/models/ecmwf-ifs/?variable=tp%20run%2Ftotal&valid_times=1&limit=20");
  });

  it("a source's EDR description, by collection alone", () => {
    expect(edrCollectionUrl(source)).toBe("/api/edr/collections/ecmwf-ifs/");
  });

  it("the encoded texture of one step, under the organisation, keyed by the render-config token", () => {
    const url = encodedPreviewUrl("kmd", source, "t2m", "2026-11-03T15:00:00+00:00", "2026-11-03T12:00:00+00:00");
    expect(url).toBe(
      "/titiler/kmd/models/ecmwf-ifs/t2m/encoded-preview.png" +
        "?time=2026-11-03T15%3A00%3A00%2B00%3A00&reftime=2026-11-03T12%3A00%3A00%2B00%3A00&v=ab12cd34",
    );
  });

  it("another variable of the same source, keyed by that variable's own token", () => {
    const url = encodedPreviewUrl("kmd", source, "msl", "2026-11-03T15:00:00+00:00", null, undefined, "ee99ff00");
    expect(url).toBe("/titiler/kmd/models/ecmwf-ifs/msl/encoded-preview.png?time=2026-11-03T15%3A00%3A00%2B00%3A00&v=ee99ff00");
  });

  it("the two-band vector texture, on the collection, with the pair named in the query", () => {
    const url = vectorPreviewUrl("kmd", wind, "2026-11-03T15:00:00+00:00", "2026-11-03T12:00:00+00:00");
    expect(url).toBe(
      "/titiler/kmd/models/ecmwf-ifs/vector-preview.png" +
        "?u_variable=10u&v_variable=10v&time=2026-11-03T15%3A00%3A00%2B00%3A00" +
        "&reftime=2026-11-03T12%3A00%3A00%2B00%3A00&v=ef56ab78",
    );
  });

  it("leaves reftime off a vector texture when the source has no run", () => {
    expect(vectorPreviewUrl("kmd", wind, "2026-11-03T15:00:00Z", null)).toBe(
      "/titiler/kmd/models/ecmwf-ifs/vector-preview.png" +
        "?u_variable=10u&v_variable=10v&time=2026-11-03T15%3A00%3A00Z&v=ef56ab78",
    );
  });

  // The two `v` strings core's own tests hold, for the same renders and data
  // (`RunDataVersionTests` in core's `ingestion/tests/test_run_api.py`): core
  // keeps a texture cacheable only under exactly this spelling (core #1080).
  const v = (url: string) => new URLSearchParams(url.split("?")[1]).get("v");
  const step = "2026-09-02T06:00:00+00:00";
  const run = "2026-09-02T00:00:00+00:00";

  it("names a step's data after the render token, as core does", () => {
    const single = { ...source, version: "fd3ed983" };
    expect(v(encodedPreviewUrl("kmd", single, "t2m", step, run, "e5f6ef6c"))).toBe("fd3ed983-e5f6ef6c");
    expect(v(encodedPreviewUrl("kmd", source, "msl", step, run, "e5f6ef6c", "fd3ed983"))).toBe("fd3ed983-e5f6ef6c");
  });

  it("names each component's render and data in a vector texture, u's first, as core does", () => {
    const pair = { ...wind, u_version: "fd3ed983", v_version: "934dea70" };
    expect(v(vectorPreviewUrl("kmd", pair, step, run, { u: "e5f6ef6c", v: "5ea71b38" }))).toBe(
      "fd3ed983-e5f6ef6c.934dea70-5ea71b38",
    );
  });

  it("keys a vector texture by the pair's joint token unless both components' data are known", () => {
    const pair = { ...wind, u_version: "fd3ed983", v_version: "934dea70" };
    expect(v(vectorPreviewUrl("kmd", pair, step, run, { u: "e5f6ef6c" }))).toBe("ef56ab78");
    expect(v(vectorPreviewUrl("kmd", pair, step, run))).toBe("ef56ab78");
  });

  it("has no vector address for a source that is not a bound pair", () => {
    expect(() => vectorPreviewUrl("kmd", source, "2026-11-03T15:00:00Z", null)).toThrow(/u and v/);
  });
});
