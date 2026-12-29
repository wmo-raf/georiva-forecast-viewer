// @vitest-environment jsdom
/** Comparison mode over the store: which run, time and texture each map gets, and what stands in for one. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Texture } from "../map/texture";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 28, 18);
const at = (hours: number) => new Date(START + hours * HOUR).toISOString().replace(".000Z", "Z");
const steps = (from: number, to: number, every: number) =>
  Array.from({ length: (to - from) / every + 1 }, (_, i) => at(from + i * every));

/** By model, its runs as [start, first step, last step, spacing] in hours from 18Z. */
let runs: Record<string, [number, number, number, number][]>;
let units: Record<string, string>;
let failing: Set<string>;
let brokenTextures: Set<string>;
let textures: string[];

const MODELS = ["gfs", "aifs", "wn", "ifs"];
const model = (slug: string) => ({ slug, name: slug.toUpperCase(), descriptor: "", symbols_model: "", catalog: "m", collection: slug });
const bound = (...slugs: string[]) => slugs.map((s) => ({ ...model(s), variable: "v", version: "x" }));
const scalar = (slug: string, sources: object[], extra = {}) => ({ slug, name: slug, kind: "scalar", icon: "", decimals: 0, sources, ...extra });
const catalogue = {
  config: { org: "kmd", org_name: "KMD", default_view: { center: [0, 0], zoom: 3 }, shore_shadow: false },
  sources: MODELS.map(model),
  weather: { label: "Weather", opens: false, sources: [] },
  quantities: [
    scalar("t2m", bound("gfs", "aifs", "wn")),
    scalar("rain", bound("aifs", "ifs"), { total_since_run_start: true }),
    scalar("cape", bound("gfs")),
  ],
};

/** A texture whose every pixel is one code. */
const texture = (code: number): Texture => ({
  image: { data: new Uint8ClampedArray([code, code, code, 255]), width: 1, height: 1 },
  bounds: [-180, -90, 180, 90],
  unscale: [0, 255],
  curve: "linear",
});

vi.mock("../map/texture", () => ({
  fetchBody: async (url: string) => {
    textures.push(url);
    const slug = url.split("/")[4];
    if (brokenTextures.has(slug)) throw new Error("500");
    const headers = new Headers({ "Cache-Control": "immutable", slug });
    return { blob: new Blob([], { type: "image/png" }), headers };
  },
  readTexture: async ({ headers }: { headers: Headers }) =>
    texture({ gfs: 100, aifs: 120, wn: 255, ifs: 90 }[headers.get("slug") ?? ""] ?? 0),
}));

function answer(url: string) {
  if (url.startsWith("/api/forecast-viewer/")) return catalogue;
  const slug = MODELS.find((m) => url.includes(`/${m}/`))!;
  if (failing.has(slug)) throw new Error("down");
  if (url.startsWith("/api/edr/")) {
    const contract = {
      image_unscale: [0, 255],
      encoding: { curve: "linear", range: [0, 255] },
      colour_table: Array.from({ length: 256 }, () => [0, 0, 0, 255]),
      legend: { gradient: [], ticks: [], under: "clamp", over: "clamp" },
    };
    return { extent: { spatial: { bbox: [[0, 0, 1, 1]] } }, parameter_names: { v: { label: "v", unit: { symbol: units[slug] ?? "°C" }, "x-georiva": contract } } };
  }
  const listed = (runs[slug] ?? []).map(([start, from, to, every]) => ({
    reference_time: at(start),
    complete: true,
    status: "closed",
    revision: 0,
    version: 1,
    valid_times: steps(from, to, every),
  }));
  return { catalog: "m", collection: slug, latest_complete: listed[0] ?? null, runs: listed };
}

let viewer: ReturnType<(typeof import("./store"))["useViewer"]>;
let compare: ReturnType<(typeof import("./compareStore"))["useCompare"]>;

async function open(search = "") {
  vi.resetModules();
  history.replaceState(null, "", `/${search}`);
  viewer = (await import("./store")).useViewer();
  compare = (await import("./compareStore")).useCompare();
  await viewer.load();
}
const ready = () => vi.waitFor(() => expect(compare.ready.value && compare.bar.time.value).toBeTruthy());
const opened = async (search: string) => {
  await open(search);
  await ready();
};
const cell = (slug: string) => compare.cells.value.find((c) => c.model === slug)!;
const order = () => compare.cells.value.map((c) => c.model);
const instant = (iso: string | null | undefined) => (Date.parse(iso ?? "") - START) / HOUR;

beforeEach(() => {
  runs = {
    gfs: [[0, 0, 240, 1], [-6, -6, 234, 1]],
    aifs: [[0, 0, 240, 6], [-6, -6, 234, 6]],
    wn: [[5, 6, 53, 1]],
    ifs: [[-6, -3, 138, 3], [-12, -9, 132, 3]],
  };
  units = {};
  failing = new Set();
  brokenTextures = new Set();
  textures = [];
  localStorage.clear();
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, status: 200, json: async () => answer(url) }));
});
afterEach(() => vi.unstubAllGlobals());

describe("comparing models", () => {
  it("opens from the single view with its model, the next one, and its time", async () => {
    await open("?source=aifs&quantity=t2m&time=2026-12-30T12:00:00Z");
    await vi.waitFor(() => expect(viewer.timelineCurrent.value).toBe(true));
    expect(compare.available.value).toBe(true);
    compare.enter();
    await ready();
    expect(order()).toEqual(["aifs", "wn"]);
    expect(compare.bar.time.value).toBe("2026-12-30T12:00:00Z");
    expect(location.search).toContain("compare=aifs,wn");
  });

  it("is not offered where one model draws the quantity", async () => {
    await open("?source=gfs&quantity=cape");
    expect(compare.available.value).toBe(false);
  });

  it("asks each model for one moment, from its own newest run", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs,wn`);
    expect(compare.cells.value.map((c) => instant(c.run?.reference_time))).toEqual([0, 0, 5]);
    expect(compare.cells.value.map((c) => instant(c.time))).toEqual([12, 12, 12]);
    // The step on screen first, on every map; then the next two of each.
    expect(textures.slice(0, 3).every((url) => url.includes(encodeURIComponent(at(12))))).toBe(true);
    await vi.waitFor(() => expect(textures).toHaveLength(9));
  });

  it("goes on after a model has ended, which says when it did", async () => {
    await opened(`?quantity=t2m&time=${at(120)}&compare=gfs,aifs,wn`);
    expect(cell("wn").url).toBeNull();
    expect(cell("wn").message?.title).toContain("Forecast ends");
    expect(cell("gfs").message).toBeNull();
  });

  it("holds nothing up for a model that fails, and tries it again", async () => {
    failing.add("aifs");
    await opened(`?quantity=t2m&time=${at(13)}&compare=gfs,aifs,wn`);
    expect(cell("aifs").message?.retry).toBe(true);
    expect(instant(compare.bar.time.value)).toBe(13);
    failing.clear();
    compare.retry(cell("aifs").key);
    await vi.waitFor(() => expect(cell("aifs").url).not.toBeNull());
    expect(instant(compare.bar.time.value)).toBe(12);
  });

  it("counts a texture that failed as settled, so playback goes on", async () => {
    brokenTextures.add("aifs");
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs`);
    expect(compare.frames[cell("aifs").key].error).toContain("500");
    brokenTextures.clear();
    compare.retry(cell("aifs").key);
    await vi.waitFor(() => expect(compare.frames[cell("aifs").key].texture).not.toBeNull());
  });

  it("does not draw a model in another unit", async () => {
    units.aifs = "K";
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs,wn`);
    expect(cell("aifs").message?.title).toBe("Measured in K, not °C");
    expect(cell("aifs").url).toBeNull();
  });

  it("says so when the runs have no time in common", async () => {
    runs.aifs = [[-240, -240, -120, 6]];
    await open("?quantity=t2m&compare=gfs,aifs");
    await vi.waitFor(() => expect(compare.warning.value).toContain("no time in common"));
    expect(cell("gfs").url).toBeNull();
  });

  it("measures differences from the reference, and from another once it is one", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs,wn`);
    compare.point.value = { lon: 30, lat: 0 };
    const said = (slug: string) => compare.readings.value[cell(slug).key];
    expect(said("gfs")).toMatchObject({ value: "100.0", difference: null });
    expect(said("aifs").difference?.text).toBe("+20.0");
    expect(said("wn")).toMatchObject({ value: "≥ 255.0", difference: null });
    compare.makeReference(cell("aifs").key);
    expect(order()).toEqual(["aifs", "gfs", "wn"]);
    expect(said("gfs").difference?.text).toBe("−20.0");
  });
});

describe("playing a comparison", () => {
  const loadedAhead = () => new Set(textures.map((url) => `${url.split("/")[4]} ${new URLSearchParams(url.split("?")[1]).get("time")}`));

  it("loads every map's next steps before it moves", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,wn`);
    compare.bar.setPlaying(true);
    await vi.waitFor(() => expect(compare.bar.moving.value).toBe(true));
    for (let hour = 12; hour < 20; hour++) {
      expect(loadedAhead()).toContain(`gfs ${at(hour)}`);
      expect(loadedAhead()).toContain(`wn ${at(hour)}`);
    }
    compare.bar.advance();
    expect(instant(compare.bar.time.value)).toBe(13);
  });

  it("is not held up by a model whose textures fail", async () => {
    brokenTextures.add("wn");
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,wn`);
    compare.bar.setPlaying(true);
    await vi.waitFor(() => expect(compare.bar.moving.value).toBe(true));
  });
});

describe("choosing what is compared", () => {
  it("keeps a map for a model without the quantity, and greys out what too few have", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs,ifs`);
    expect(cell("ifs").message?.title).toBe("IFS does not have t2m");
    expect(compare.choices.value.map((c) => c.enabled)).toEqual([true, true, false]);
    compare.pickQuantity("cape");
    expect(compare.quantity.value?.slug).toBe("t2m");
    compare.pickQuantity("rain");
    await vi.waitFor(() => expect(cell("ifs").url).not.toBeNull());
    expect(cell("gfs").message?.title).toBe("GFS does not have rain");
  });

  it("swaps two maps rather than show one model twice, and never goes below two", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs`);
    compare.pickModel(cell("gfs").key, "aifs");
    expect(order()).toEqual(["aifs", "gfs"]);
    compare.removeModel(cell("gfs").key);
    expect(order()).toHaveLength(2);
    compare.addModel("wn");
    compare.removeModel(cell("aifs").key);
    expect(order()).toEqual(["gfs", "wn"]);
    expect(compare.cells.value[0].reference).toBe(true);
  });

  it("lets two maps change places, each with its run, but never the reference", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs@${at(-6)},wn`);
    const [gfs, aifs, wn] = compare.cells.value.map((c) => c.key);
    expect([gfs, aifs, wn].map(compare.movable)).toEqual([false, true, true]);
    const asked = textures.length;
    compare.swapMaps(aifs, wn);
    expect(compare.cells.value.map((c) => c.key)).toEqual([gfs, wn, aifs]);
    expect(instant(cell("aifs").run?.reference_time)).toBe(-6);
    await vi.waitFor(() => expect(location.search).toContain("compare=gfs,wn,aifs@"));
    expect(textures).toHaveLength(asked);
    compare.swapMaps(gfs, wn);
    expect(order()).toEqual(["gfs", "wn", "aifs"]);
    compare.removeModel(wn);
    expect(compare.movable(aifs)).toBe(false);
  });

  it("writes a run to the address only once it is picked", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs,aifs`);
    expect(location.search).not.toContain("@");
    compare.pickRun(cell("gfs").key, at(-6));
    await ready();
    expect(location.search).toContain("compare=gfs@2026-12-28T12:00:00Z,aifs");
    expect(instant(cell("aifs").run?.reference_time)).toBe(0);
  });
});

describe("totals since the run started", () => {
  it("are compared from the newest start every model has", async () => {
    await opened(`?quantity=rain&time=${at(12)}&compare=aifs,ifs`);
    expect(instant(compare.sharedStart.value)).toBe(-6);
    expect(compare.cells.value.map((c) => instant(c.run?.reference_time))).toEqual([-6, -6]);
    expect(compare.warning.value).toBeNull();
  });

  it("move together to another start, which the address keeps", async () => {
    runs.aifs.push([-12, -12, 228, 6]);
    await opened(`?quantity=rain&time=${at(12)}&compare=aifs,ifs`);
    compare.pickSharedRun(at(-12));
    await ready();
    expect(compare.cells.value.map((c) => instant(c.run?.reference_time))).toEqual([-12, -12]);
    expect(location.search).toContain("run=2026-12-28T06:00:00Z");
  });

  it("warn when no start is shared", async () => {
    runs.ifs = [[-3, 0, 138, 3]];
    await opened(`?quantity=rain&time=${at(12)}&compare=aifs,ifs`);
    expect(compare.sharedStart.value).toBeNull();
    expect(compare.warning.value).toContain("different periods");
  });
});

describe("in and out by address", () => {
  it("goes back to the first model at the time and run on screen", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs@${at(-6)},aifs`);
    compare.bar.setStep(compare.bar.step.value + 1);
    compare.exit();
    await vi.waitFor(() => expect(viewer.timelineCurrent.value).toBe(true));
    expect(viewer.source.value?.slug).toBe("gfs");
    expect(instant(viewer.time.value)).toBe(18);
    expect(instant(viewer.selectedRun.value)).toBe(-6);
    await vi.waitFor(() => expect(location.search).not.toContain("compare"));
    expect(viewer.linkNotice.value).toBeNull();
  });

  it("opens one model, and says why, where fewer than two can be shown", async () => {
    await open(`?source=gfs&quantity=t2m&compare=gfs,gone`);
    expect(compare.on.value).toBe(false);
    expect(viewer.linkNotice.value).toContain("Fewer than two of the models");
  });

  it("opens one model on a phone", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("720px"), addEventListener: () => {} }));
    await open(`?source=gfs&quantity=t2m&compare=gfs,aifs`);
    expect(compare.on.value).toBe(false);
    expect(compare.available.value).toBe(false);
    expect(viewer.linkNotice.value).toContain("larger screen");
  });

  it("opens the newest run in place of one that is gone, says so, and stops asking for it", async () => {
    await opened(`?quantity=t2m&time=${at(12)}&compare=gfs@${at(-240)},aifs,gone`);
    expect(viewer.linkNotice.value).toContain("run of GFS is no longer available");
    expect(viewer.linkNotice.value).toContain("“gone” is not available here");
    await vi.waitFor(() => expect(location.search).toContain("compare=gfs,aifs&"));
  });
});
