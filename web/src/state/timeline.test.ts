import { describe, expect, it } from "vitest";
import type { RunsResponse } from "../api/types";
import { buildTimeline, overlayTime, pairSteps, stepIndex } from "./timeline";

function run(reference_time: string, valid_times: string[], complete = true) {
  return { reference_time, complete, status: complete ? "closed" : "open", revision: 0, version: 1, valid_times };
}

// One variable's runs (core #896): a run-total accumulation, so each run's
// first step — its reference time — is missing.
const precipitation: RunsResponse = {
  catalog: "models",
  collection: "ecmwf-ifs",
  latest_complete: run("2026-11-03T12:00:00+00:00", ["2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00"]),
  runs: [
    run("2026-11-04T00:00:00+00:00", ["2026-11-04T03:00:00+00:00"], false),
    run("2026-11-03T12:00:00+00:00", ["2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00"]),
    run("2026-11-03T06:00:00+00:00", []),
    run("2026-11-03T00:00:00+00:00", ["2026-11-03T03:00:00+00:00"]),
  ],
};

describe("a layer's timeline is its variable's runs and steps", () => {
  it("offers complete runs holding the variable, newest first, each with its own steps", () => {
    expect(buildTimeline(precipitation, null).runs).toEqual([
      { reference_time: "2026-11-03T12:00:00+00:00", valid_times: ["2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00"] },
      { reference_time: "2026-11-03T00:00:00+00:00", valid_times: ["2026-11-03T03:00:00+00:00"] },
    ]);
  });

  it("opens on the latest complete run", () => {
    expect(buildTimeline(precipitation, null).selected).toBe("2026-11-03T12:00:00+00:00");
  });

  it("keeps the run on screen when the layer has it", () => {
    expect(buildTimeline(precipitation, "2026-11-03T00:00:00+00:00").selected).toBe("2026-11-03T00:00:00+00:00");
  });

  it("falls back to the latest complete run when the layer lacks the run on screen", () => {
    expect(buildTimeline(precipitation, "2026-11-03T06:00:00+00:00").selected).toBe("2026-11-03T12:00:00+00:00");
  });

  it("falls back to the newest run holding the variable when the latest complete run lacks it", () => {
    const lateArrival = {
      ...precipitation,
      latest_complete: run("2026-11-03T06:00:00+00:00", []),
    };
    expect(buildTimeline(lateArrival, null).selected).toBe("2026-11-03T12:00:00+00:00");
  });

  it("has nothing selected when no run holds the variable", () => {
    const none = { ...precipitation, latest_complete: null, runs: [run("2026-11-04T00:00:00+00:00", [], false)] };
    expect(buildTimeline(none, null)).toEqual({ runs: [], selected: null });
  });
});

describe("stepping wraps within the run", () => {
  it("steps forward and wraps to the start", () => {
    expect(stepIndex(0, 3, +1)).toBe(1);
    expect(stepIndex(2, 3, +1)).toBe(0);
  });
  it("steps back and wraps to the end", () => {
    expect(stepIndex(0, 3, -1)).toBe(2);
  });
  it("stays put with no steps", () => {
    expect(stepIndex(0, 0, +1)).toBe(0);
  });
});

describe("an overlay draws only at a step it holds", () => {
  const steps = ["2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00"];

  it("draws at a step it holds", () => {
    expect(overlayTime(steps, "2026-11-03T18:00:00+00:00")).toBe("2026-11-03T18:00:00+00:00");
  });

  it("draws nothing at a step it lacks", () => {
    expect(overlayTime(steps, "2026-11-03T12:00:00+00:00")).toBeNull();
  });

  it("draws nothing until its steps are known", () => {
    expect(overlayTime(null, "2026-11-03T18:00:00+00:00")).toBeNull();
  });

  it("draws nothing with no step on screen", () => {
    expect(overlayTime(steps, null)).toBeNull();
  });
});

describe("the wind pair holds the steps both its components hold", () => {
  it("keeps the steps u and v share, in order", () => {
    const u = ["2026-11-03T12:00:00+00:00", "2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00"];
    const v = ["2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00", "2026-11-03T21:00:00+00:00"];
    expect(pairSteps(u, v)).toEqual(["2026-11-03T15:00:00+00:00", "2026-11-03T18:00:00+00:00"]);
  });

  it("is unknown while either component is", () => {
    expect(pairSteps(["2026-11-03T15:00:00+00:00"], null)).toBeNull();
  });
});
