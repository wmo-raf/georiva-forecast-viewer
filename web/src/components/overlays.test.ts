// @vitest-environment jsdom
/** The Overlays control over the store: when it stands, what it lists, and what the map is given to draw. */
import { type DOMWrapper, enableAutoUnmount, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN = "2026-09-02T00:00:00+00:00";
const TIMES = ["2026-09-02T00:00:00+00:00", "2026-09-02T06:00:00+00:00", "2026-09-03T06:00:00+00:00"];

const model = (slug: string) => ({ slug, name: slug.toUpperCase(), descriptor: "", symbols_model: "", catalog: "models", collection: slug });
const areaSet = (name: string) => ({ name, catalog: "models", collection: name, variable: "areas" });
const scalar = (slug: string, sources: object[]) => ({ slug, name: slug, kind: "scalar", icon: "", decimals: 0, sources });

const catalogue = {
  config: { org: "kmd", org_name: "KMD", default_view: { center: [0, 0], zoom: 3 }, shore_shadow: false },
  sources: [model("aifs"), model("ifs")],
  weather: { label: "Weather", opens: false, sources: [] },
  quantities: [
    scalar("rain", [
      { ...model("aifs"), variable: "tp", version: "a", areas: [areaSet("wet"), areaSet("very-wet")] },
      { ...model("ifs"), variable: "tp", version: "b" },
    ]),
    scalar("t2m", [{ ...model("aifs"), variable: "t2m", version: "c" }]),
  ],
};

const day = {
  time: "2026-09-03T00:00:00+00:00",
  window: ["2026-09-02T00:00:00Z", "2026-09-03T00:00:00Z"],
  url: "/api/display/models/wet/day-1/areas_geojson/",
  areas: { direction: "above", units: "mm", levels: [{ level: 10, polygons: 3, empty: false, color: "#fde68a", name: "" }, { level: 25, polygons: 0, empty: true, color: "#fbbf24", name: "" }] },
};

let shapes: object[];
let asked: string[];

function answer(url: string) {
  asked.push(url);
  if (url.startsWith("/api/forecast-viewer/")) return catalogue;
  if (url.startsWith("/api/edr/")) return { extent: { spatial: { bbox: [[0, 0, 1, 1]] } }, parameter_names: {} };
  if (url.startsWith("/api/display/")) return { shapes };
  const run = { reference_time: RUN, complete: true, status: "closed", revision: 0, version: 1, valid_times: TIMES };
  return { catalog: "models", collection: "", latest_complete: run, runs: [run] };
}

enableAutoUnmount(afterEach);

let viewer: ReturnType<(typeof import("../state/store"))["useViewer"]>;
let control: VueWrapper;
let key: VueWrapper;

const listings = () => asked.filter((url) => url.startsWith("/api/display/"));
const boxes = () => control.findAll<HTMLInputElement>(".overlays__level input");
const areasSwitch = () => control.find<HTMLInputElement>(".switch");

async function set(input: DOMWrapper<HTMLInputElement>, on: boolean) {
  input.element.checked = on;
  await input.trigger("change");
}

beforeEach(async () => {
  shapes = [day];
  asked = [];
  vi.resetModules();
  localStorage.clear();
  // The view on screen is kept in the address, and the last test's is not this one's.
  history.replaceState(null, "", "/");
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, status: 200, json: async () => answer(url) }));
  viewer = (await import("../state/store")).useViewer();
  await viewer.load();
  await vi.waitFor(() => expect(viewer.timelineCurrent.value).toBe(true));
  viewer.setStep(1);
  control = mount((await import("./OverlaysControl.vue")).default, { attachTo: document.body });
  key = mount((await import("./AreasKey.vue")).default);
});

afterEach(() => vi.unstubAllGlobals());

/** The panel open, and areas switched on in it. */
async function turnOn() {
  await control.find(".overlays__pill").trigger("click");
  await set(areasSwitch(), true);
  await vi.waitFor(() => expect(viewer.areasLoading.value).toBe(false));
}

describe("the Overlays control", () => {
  it("starts with areas off, and asks for none", () => {
    expect(control.find(".overlays__badge").exists()).toBe(false);
    expect(listings()).toEqual([]);
    expect(viewer.areasUrl.value).toBeNull();
  });

  it("asks for the run's areas once on, and gives the map the step's own", async () => {
    await turnOn();
    const [url] = listings();
    expect(new URLSearchParams(url.split("?")[1]).get("reference_time")).toBe(RUN);
    expect(viewer.areasUrl.value).toBe(day.url);
    expect(control.find(".overlays__badge").text()).toBe("1");
    expect(control.findAll(".overlays__level").map((l) => l.text())).toEqual(["≥ 10 mm3 areas", "≥ 25 mmnone"]);
  });

  it("switches one level and remembers it", async () => {
    await turnOn();
    await set(boxes()[0], false);
    expect(viewer.areaLevels.value.map((l) => l.on)).toEqual([false, true]);
    expect(JSON.parse(localStorage.getItem("georiva-forecast-viewer:areas")!)).toMatchObject({
      on: true,
      off: { "models/wet/areas": [10] },
    });
  });

  it("shows one set at a time, chosen by name", async () => {
    await turnOn();
    await control.find("select").setValue("models/very-wet/areas");
    expect(viewer.areaSet.value?.name).toBe("very-wet");
    expect(listings().at(-1)).toContain("/api/display/models/very-wet/");
  });

  it("stands only over the quantity areas were made from, and brings them back with it", async () => {
    await turnOn();
    viewer.pickQuantity("t2m");
    await vi.waitFor(() => expect(control.find(".overlays").exists()).toBe(false));
    expect(viewer.areasUrl.value).toBeNull();

    viewer.pickQuantity("rain");
    await vi.waitFor(() => expect(viewer.areasUrl.value).toBe(day.url));
    expect(control.find(".overlays__pill").attributes("aria-expanded")).toBe("false");
  });

  it("says when the model on screen has none, and keeps the switch for one that has", async () => {
    await turnOn();
    viewer.pickSource("ifs");
    await vi.waitFor(() => expect(control.text()).toContain("Not made for IFS"));
    expect(control.find("fieldset").attributes("disabled")).toBeDefined();
    expect(areasSwitch().element.checked).toBe(false);
    expect(control.find(".overlays__badge").exists()).toBe(false);
    expect(viewer.state.areas.on).toBe(true);
  });
});

describe("the layer and its areas", () => {
  const beneath = () => control.find<HTMLInputElement>(".overlays__beneath input");

  it("fade apart, each remembered", async () => {
    await turnOn();
    expect(viewer.state.layerOpacity).toBe(0.85);
    await control.find(".fader input").setValue("30");
    expect(viewer.state.areas.fill).toBe(0.3);
    expect(viewer.state.layerOpacity).toBe(0.85);

    const layers = mount((await import("./LayerList.vue")).default);
    await layers.find(".fader input").setValue("40");
    expect(viewer.state.layerOpacity).toBe(0.4);
    expect(JSON.parse(localStorage.getItem("georiva-forecast-viewer:layer-opacity")!)).toBe(0.4);
    expect(JSON.parse(localStorage.getItem("georiva-forecast-viewer:areas")!).fill).toBe(0.3);
  });

  it("let the layer be taken out from under them, until they are off", async () => {
    await turnOn();
    await set(beneath(), false);
    expect(viewer.layerDrawn.value).toBe(false);
    await set(areasSwitch(), false);
    expect(viewer.layerDrawn.value).toBe(true);
    await set(areasSwitch(), true);
    expect(viewer.layerDrawn.value).toBe(true);
  });

  it("bring the layer back for another quantity, or a model with no areas", async () => {
    await turnOn();
    await set(beneath(), false);
    viewer.pickQuantity("t2m");
    await vi.waitFor(() => expect(viewer.state.layerBeneath).toBe(true));
    viewer.pickQuantity("rain");
    viewer.setLayerBeneath(false);
    viewer.pickSource("ifs");
    await vi.waitFor(() => expect(viewer.state.layerBeneath).toBe(true));
  });
});

describe("the key", () => {
  it("stands while areas are on and the panel is closed", async () => {
    await turnOn();
    expect(key.find(".areas-key").exists()).toBe(false);
    await control.find(".settings__close").trigger("click");
    expect(key.text()).toContain("wet");
    expect(key.find(".areas-key__levels").text()).toMatch(/^≥\s*10\s*25\s*mm$/);
  });

  it("opens the panel", async () => {
    await turnOn();
    await control.find(".settings__close").trigger("click");
    await key.find(".areas-key").trigger("click");
    expect(control.find("#overlays-panel").exists()).toBe(true);
    expect(key.find(".areas-key").exists()).toBe(false);
  });

  it("says when the run's areas are not made yet", async () => {
    shapes = [];
    await turnOn();
    await control.find(".settings__close").trigger("click");
    expect(key.text()).toContain("Not ready for this run yet");
  });

  it("says when the step has none, before the first day made or after the last", async () => {
    await turnOn();
    await control.find(".settings__close").trigger("click");
    viewer.setStep(0);
    await vi.waitFor(() => expect(key.text()).toContain("None at this step"));
    viewer.setStep(1);
    await vi.waitFor(() => expect(key.text()).not.toContain("None"));
    viewer.setStep(2);
    await vi.waitFor(() => expect(key.text()).toContain("None at this step"));
  });
});
