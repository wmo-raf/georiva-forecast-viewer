import { describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { HttpError } from "../api/client";
import { createMockForecast } from "../meteogram/mockForecast";
import type { ForecastJSON } from "../meteogram/types";
import { createPointForecast, insideBbox, placeLabel, stepSummary, type Bbox, type Loader } from "./pointForecast";

const BBOX: Bbox = [33.9, -4.7, 41.9, 5.1];
const NAIROBI = { lon: 36.8172, lat: -1.2864, name: "Nairobi" };
const MOMBASA = { lon: 39.6682, lat: -4.0435, name: "Mombasa" };
const forecast = createMockForecast();
const outside: ForecastJSON = { properties: { meta: { error: "no data at the given location" }, timeseries: [] } };

/** A loader whose answers the test hands out, one per call, in any order. */
function fakeLoader() {
  const calls: {
    model: string;
    lat: number;
    lon: number;
    resolve: (f: ForecastJSON) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const load: Loader = (model, lat, lon) =>
    new Promise((resolve, reject) => {
      calls.push({ model, lat, lon, resolve, reject });
    });
  return { load, calls };
}

/** Let the loader's promise settle and its handlers run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0)).then(nextTick);

describe("placeLabel", () => {
  it("is the town's name when the click was on a town", () => {
    expect(placeLabel(NAIROBI)).toBe("Nairobi");
  });

  it("is the coordinates, with hemispheres, anywhere else", () => {
    expect(placeLabel({ lon: 36.8172, lat: -1.2864, name: null })).toBe("1.29° S, 36.82° E");
    expect(placeLabel({ lon: -0.1, lat: 51.5, name: null })).toBe("51.50° N, 0.10° W");
  });
});

describe("insideBbox", () => {
  it("takes the edges as inside", () => {
    expect(insideBbox(BBOX, 33.9, -4.7)).toBe(true);
    expect(insideBbox(BBOX, 36.8, -1.3)).toBe(true);
  });

  it("is false beyond any edge", () => {
    expect(insideBbox(BBOX, 30, 0)).toBe(false);
    expect(insideBbox(BBOX, 36, 6)).toBe(false);
  });
});

describe("stepSummary", () => {
  it("reads the step nearest the time on screen, as the meteogram's tooltip does", () => {
    const time = forecast.properties.timeseries[3]!.time;
    const summary = stepSummary(forecast, time)!;
    expect(summary.t).toBe(Date.parse(time));
    expect(summary.symbolCode).toBe(forecast.properties.timeseries[3]!.data.next_1_hours!.summary!.symbol_code);
    expect(summary.rows.map((r) => r.label)).toEqual(["Temperature", "Precipitation", "Wind"]);
  });

  it("falls back to the first step with no time, and to nothing with no forecast", () => {
    expect(stepSummary(forecast, null)!.t).toBe(Date.parse(forecast.properties.timeseries[0]!.time));
    expect(stepSummary(outside, null)).toBeNull();
  });
});

describe("createPointForecast", () => {
  it("opens the popup on a pick and loads the point from the model", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    expect(point.state.pin).toEqual(NAIROBI);
    expect(point.popupOpen.value).toBe(true);
    expect(point.state.status).toBe("loading");
    expect(calls).toMatchObject([{ model: "ecmwf", lat: NAIROBI.lat, lon: NAIROBI.lon }]);

    calls[0]!.resolve(forecast);
    await settle();
    expect(point.state.status).toBe("ready");
    expect(point.state.forecast).toBe(forecast);
  });

  it("says outside without asking when the point is beyond the model's area", () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, { lon: 10, lat: 10, name: null });
    expect(point.state.status).toBe("outside");
    expect(calls).toHaveLength(0);
  });

  it("says outside when Forti answers with no timeseries", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    calls[0]!.resolve(outside);
    await settle();
    expect(point.state.status).toBe("outside");
  });

  it("says unavailable when the route fails", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    calls[0]!.reject(new HttpError("/api/forecast/ecmwf/", 503));
    await settle();
    expect(point.state.status).toBe("unavailable");
  });

  it("drops an answer for a place the user has since left", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    point.pick("ecmwf", BBOX, MOMBASA);
    calls[1]!.resolve(forecast);
    calls[0]!.resolve(outside);
    await settle();
    expect(point.state.pin).toEqual(MOMBASA);
    expect(point.state.status).toBe("ready");
  });

  it("can be switched on only once the forecast is in", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    point.setOn(true);
    expect(point.state.on).toBe(false);

    calls[0]!.resolve(forecast);
    await settle();
    point.setOn(true);
    expect(point.state.on).toBe(true);
    expect(point.popupOpen.value).toBe(false);
    expect(point.state.shown).toEqual({ pick: NAIROBI, forecast });
  });

  it("stays on: a later pick redraws the meteogram with no popup", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    calls[0]!.resolve(forecast);
    await settle();
    point.setOn(true);

    const other = createMockForecast({ start: "2026-09-17T00:00:00Z" });
    point.pick("ecmwf", BBOX, MOMBASA);
    expect(point.popupOpen.value).toBe(false);
    // The last chart stays up while the next one loads.
    expect(point.state.shown?.pick).toEqual(NAIROBI);
    calls[1]!.resolve(other);
    await settle();
    expect(point.state.shown).toEqual({ pick: MOMBASA, forecast: other });
    expect(point.state.problem).toBeNull();
  });

  it("keeps the last good chart, and its pin, when a later pick fails", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    calls[0]!.resolve(forecast);
    await settle();
    point.setOn(true);

    point.pick("ecmwf", BBOX, { lon: 10, lat: 10, name: null });
    expect(point.state.shown?.pick).toEqual(NAIROBI);
    expect(point.state.pin).toEqual(NAIROBI);
    expect(point.state.problem).toBe("outside");

    point.pick("ecmwf", BBOX, MOMBASA);
    calls[1]!.reject(new Error("network"));
    await settle();
    expect(point.state.shown?.pick).toEqual(NAIROBI);
    expect(point.state.pin).toEqual(NAIROBI);
    expect(point.state.problem).toBe("unavailable");
  });

  it("dismissing the popup takes the pin away", async () => {
    const { load } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    point.dismiss();
    expect(point.state.pin).toBeNull();
    expect(point.popupOpen.value).toBe(false);
  });

  it("closing the meteogram forgets everything, and the next pick opens the popup again", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    calls[0]!.resolve(forecast);
    await settle();
    point.setOn(true);
    point.close();
    expect(point.state).toMatchObject({ on: false, pin: null, shown: null, problem: null });

    point.pick("ecmwf", BBOX, MOMBASA);
    expect(point.popupOpen.value).toBe(true);
  });

  it("a late answer after closing is dropped", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    point.close();
    calls[0]!.resolve(forecast);
    await settle();
    expect(point.state.pin).toBeNull();
    expect(point.state.forecast).toBeNull();
  });

  it("asks another model for the same place when the model changes", async () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.pick("ecmwf", BBOX, NAIROBI);
    calls[0]!.resolve(forecast);
    await settle();
    point.setOn(true);

    point.reload("wrf", BBOX);
    expect(calls[1]).toMatchObject({ model: "wrf", lat: NAIROBI.lat, lon: NAIROBI.lon });
    calls[1]!.resolve(forecast);
    await settle();
    expect(point.state.shown?.pick).toEqual(NAIROBI);
  });

  it("does nothing on a model change with nothing picked", () => {
    const { load, calls } = fakeLoader();
    const point = createPointForecast(load);
    point.reload("wrf", BBOX);
    expect(calls).toHaveLength(0);
  });
});
