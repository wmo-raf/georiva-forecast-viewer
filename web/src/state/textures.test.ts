/** The texture addresses the store builds, from what the catalogue and the runs route answer (core #1080). */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN = "2026-09-02T00:00:00+00:00";
const TIMES = ["2026-09-02T06:00:00+00:00", "2026-09-02T12:00:00+00:00"];

const model = (slug: string) => ({ slug, name: slug, descriptor: "", symbols_model: "", catalog: "models", collection: slug });
const pressure = { variable: "msl", interval: 4, to_hpa: 1, version: "msl00000" };
const ifs = { ...model("ifs"), pressure };

const catalogue = {
  config: { org: "kmd", org_name: "KMD", default_view: { center: [0, 0], zoom: 3 }, shore_shadow: false },
  sources: [model("ifs"), model("wrf")],
  weather: { label: "Weather", opens: false, sources: [] },
  quantities: [
    {
      slug: "t2m", name: "Temperature", kind: "scalar", icon: "", decimals: 0,
      sources: [
        { ...ifs, variable: "t2m", version: "t2m00000" },
        { ...model("wrf"), variable: "t2", version: "t2000000" },
      ],
    },
    {
      slug: "wind", name: "Wind", kind: "vector", icon: "", decimals: 0,
      sources: [{ ...ifs, u: "10u", v: "10v", version: "pair0000", u_version: "10u00000", v_version: "10v00000" }],
    },
  ],
};

/** Each variable's `data_versions`; a variable without any is listed as an older core lists it. */
let versions: Record<string, string[]>;
let asked: string[];

async function answer(url: string) {
  asked.push(url);
  if (url.startsWith("/api/forecast-viewer/")) return catalogue;
  if (url.startsWith("/api/edr/")) return { extent: { spatial: { bbox: [[0, 0, 1, 1]] } }, parameter_names: {} };
  const variable = new URLSearchParams(url.split("?")[1]).get("variable")!;
  const run = { reference_time: RUN, complete: true, status: "closed", revision: 0, version: 1, valid_times: TIMES };
  const listed = versions[variable] ? { ...run, data_versions: versions[variable] } : run;
  return { catalog: "models", collection: "", latest_complete: listed, runs: [listed] };
}

const v = (url: string | null) => new URLSearchParams(url?.split("?")[1]).get("v");
const settled = () => vi.waitFor(() => expect(viewer.timelineCurrent.value).toBe(true));
let viewer: ReturnType<(typeof import("./store"))["useViewer"]>;

/** The viewer on IFS temperature at its first step, with wind and isobars on. */
async function open() {
  await viewer.load();
  await settled();
  viewer.setWind({ on: true });
  viewer.setPressure({ isobars: true });
  viewer.setStep(0);
  await vi.waitFor(() => expect(viewer.windTextureUrl.value && viewer.pressureTextureUrl.value).toBeTruthy());
}

beforeEach(async () => {
  asked = [];
  versions = { t2m: ["ta", "tb"], "10u": ["ua", "ub"], "10v": ["va", "vb"], msl: ["pa", "pb"], t2: ["wa", "wb"] };
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, status: 200, json: () => answer(url) }));
  vi.resetModules();
  viewer = (await import("./store")).useViewer();
});

afterEach(() => vi.unstubAllGlobals());

describe("the textures of a step", () => {
  it("each name the data of that step", async () => {
    await open();
    expect(v(viewer.textureUrl.value)).toBe("t2m00000-ta");
    expect(v(viewer.windTextureUrl.value)).toBe("10u00000-ua.10v00000-va");
    expect(v(viewer.pressureTextureUrl.value)).toBe("msl00000-pa");

    viewer.setStep(1);
    expect(v(viewer.textureUrl.value)).toBe("t2m00000-tb");
    expect(v(viewer.windTextureUrl.value)).toBe("10u00000-ub.10v00000-vb");
    expect(v(viewer.pressureTextureUrl.value)).toBe("msl00000-pb");
  });

  it("are drawn by the render tokens alone from a core that lists no data versions", async () => {
    versions = {};
    await open();
    expect(v(viewer.textureUrl.value)).toBe("t2m00000");
    expect(v(viewer.windTextureUrl.value)).toBe("pair0000");
    expect(v(viewer.pressureTextureUrl.value)).toBe("msl00000");
  });

  it("have another address once the runs are listed again with corrected data", async () => {
    await open();
    versions = { ...versions, t2m: ["tc", "tb"], "10v": ["vc", "vb"], msl: ["pc", "pb"] };
    viewer.pickSource("wrf");
    await settled();
    viewer.pickSource("ifs");
    await settled();
    viewer.setStep(0);
    await vi.waitFor(() => expect(v(viewer.windTextureUrl.value)).toBe("10u00000-ua.10v00000-vc"));
    expect(v(viewer.textureUrl.value)).toBe("t2m00000-tc");
    expect(v(viewer.pressureTextureUrl.value)).toBe("msl00000-pc");
  });

  it("ask for one listing per variable, however many steps are shown", async () => {
    await open();
    viewer.setStep(1);
    viewer.setStep(0);
    expect(asked.filter((url) => url.startsWith("/api/runs/")).length).toBe(4);
  });
});
