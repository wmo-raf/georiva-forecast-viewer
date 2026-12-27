// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent } from "vue";
import { iconUrl } from "../map/weatherIcons";
import Meteogram from "./Meteogram.vue";
import { createMockForecast } from "./mockForecast";
import { normalizeForecast } from "./normalize";
import { buildMeteogramLayout } from "./useMeteogramLayout";

const forecast = createMockForecast();
const viewerIcons = (code: string) => iconUrl(code) ?? null;
const base = { forecast, iconResolver: viewerIcons };
let wrapper: VueWrapper | undefined;

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});

/** jsdom has no layout, so give an SVG a fixed on-screen rectangle. */
function fakeRect(el: Element, width: number) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: width,
    bottom: 100,
    width,
    height: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

function precipitationAt(clientX: number) {
  const svg = wrapper!.find("svg");
  fakeRect(svg.element, 900);
  return svg.trigger("pointermove", { clientX, clientY: 60 }).then(() => {
    const row = wrapper!.findAll(".fg-tooltip__row").find((r) => r.find("dt").text() === "Precipitation")!;
    return row.find("dd").text();
  });
}

describe("Meteogram", () => {
  it("renders the graph for a forecast and shows an empty state without data", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900, timeZone: "Africa/Nairobi" } });
    expect(wrapper.find("svg").exists()).toBe(true);
    expect(wrapper.find("path.meteogram__temp-line").attributes("d")).toMatch(/^M/);
    expect(wrapper.findAll("rect.meteogram__precip-bar").length).toBeGreaterThan(20);

    await wrapper.setProps({ forecast: null });
    expect(wrapper.find("svg").exists()).toBe(false);
    expect(wrapper.text()).toContain("No forecast data");
  });

  it("holds the left-hand scales in place once the chart is scrolled from under them", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 560 } });
    const scroller = wrapper.find(".meteogram__scroller");
    expect(wrapper.find(".meteogram__held").exists()).toBe(false);

    scroller.element.scrollLeft = 120;
    await scroller.trigger("scroll");
    const held = wrapper.findAll(".meteogram__held text").map((t) => t.text());
    expect(held.some((label) => label.endsWith("°"))).toBe(true);
    expect(held).toContain("0");

    scroller.element.scrollLeft = 0;
    await scroller.trigger("scroll");
    expect(wrapper.find(".meteogram__held").exists()).toBe(false);
  });

  it("widens a long forecast until every whole day has room for its name", () => {
    const long = createMockForecast({ hourlyHours: 0, totalHours: 14 * 24 });
    const names = () => wrapper!.findAll(".meteogram__day-label").length;

    wrapper = mount(Meteogram, { props: { ...base, forecast: long, width: 390 } });
    expect(names()).toBe(0);
    wrapper.unmount();

    wrapper = mount(Meteogram, { props: { ...base, forecast: long, width: 390, minDayWidth: 48 } });
    expect(names()).toBeGreaterThanOrEqual(13);
  });

  it("draws the icons the map draws", () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900 } });
    const images = wrapper.findAll("image.meteogram__symbol-icon");
    expect(images.length).toBeGreaterThan(5);
    const mapIcons = new Set(normalizeForecast(forecast).map((p) => p.symbolCode && iconUrl(p.symbolCode)));
    for (const img of images) expect(mapIcons).toContain(img.attributes("href"));
  });

  it("draws a placeholder instead of a broken image for a code with no icon", () => {
    wrapper = mount(Meteogram, { props: { forecast, width: 900, iconResolver: () => null } });
    expect(wrapper.findAll("image").length).toBe(0);
    expect(wrapper.findAll("circle.meteogram__symbol-missing").length).toBeGreaterThan(5);
  });

  it("tints the nights at the forecast's own point, in both panels", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900, timeZone: "Africa/Nairobi" } });
    const nights = wrapper.findAll("rect.meteogram__night");
    expect(nights.length).toBeGreaterThan(4);
    expect(nights.length % 2).toBe(0);
    expect(wrapper.findAll(".meteogram__vgrid line").length).toBeGreaterThan(4);

    await wrapper.setProps({ forecast: { ...forecast, geometry: undefined } });
    expect(wrapper.findAll("rect.meteogram__night")).toHaveLength(0);
    expect(wrapper.findAll(".meteogram__vgrid line")).toHaveLength(0);
  });

  it("prints the amount over each bar wide enough to hold it", () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 1400 } });
    const labels = wrapper.findAll("text.meteogram__precip-label").map((t) => t.text());
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label).toMatch(/^\d+(\.\d)?$/);
  });

  it("re-lays out when width changes", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 700 } });
    expect(wrapper.find("svg").attributes("viewBox")).toMatch(/^0 0 700 /);
    await wrapper.setProps({ width: 1100 });
    expect(wrapper.find("svg").attributes("viewBox")).toMatch(/^0 0 1100 /);
  });

  it("never goes narrower than minWidth", () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 200, minWidth: 560 } });
    expect(wrapper.find("svg").attributes("viewBox")).toMatch(/^0 0 560 /);
  });

  it("names the place in its accessible label", () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900, locationName: "Nairobi" } });
    expect(wrapper.find("svg").attributes("aria-label")).toBe("Forecast meteogram: Nairobi");
  });

  it("gives each instance its own arrow symbol id", () => {
    // useId() is unique within one app, so mount both inside a single parent
    const Two = defineComponent({
      components: { Meteogram },
      setup: () => ({ forecast, viewerIcons }),
      template:
        '<div><Meteogram :forecast="forecast" :icon-resolver="viewerIcons" :width="900" />' +
        '<Meteogram :forecast="forecast" :icon-resolver="viewerIcons" :width="900" /></div>',
    });
    wrapper = mount(Two);
    const ids = wrapper.findAll("symbol").map((s) => s.attributes("id"));
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const u of wrapper.findAll("use")) expect(ids).toContain(u.attributes("href")!.slice(1));
  });

  it("shows a tooltip with the zone name while hovered", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900, timeZone: "Africa/Nairobi" }, attachTo: document.body });
    const svg = wrapper.find("svg");
    fakeRect(svg.element, 900);
    await svg.trigger("pointermove", { clientX: 300, clientY: 50 });
    expect(wrapper.find(".fg-tooltip").exists()).toBe(true);
    expect(wrapper.find(".fg-tooltip__title").text()).toMatch(/GMT\+3|EAT/);
    expect(wrapper.findAll(".fg-tooltip__row").map((r) => r.find("dt").text())).toEqual([
      "Temperature",
      "Precipitation",
      "Wind",
    ]);
    await svg.trigger("pointerleave");
    expect(wrapper.find(".fg-tooltip").exists()).toBe(false);
  });

  it("labels a 6-hour precipitation total in the tooltip", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900 }, attachTo: document.body });
    const pts = normalizeForecast(forecast);
    const sixHourly = pts[pts.length - 3]!; // coarse step, and not the final entry (which has no period data)
    expect(sixHourly.periodMs).toBe(6 * 3_600_000);
    const x = buildMeteogramLayout(pts, { width: 900 })!.xAt(sixHourly.t);
    expect(await precipitationAt(x)).toMatch(/ \/ 6 h$/);
  });

  it("shows a dash, not 0 mm, for the final entry that has no period data", async () => {
    wrapper = mount(Meteogram, { props: { ...base, width: 900 }, attachTo: document.body });
    expect(await precipitationAt(99999)).toBe("–");
  });
});
