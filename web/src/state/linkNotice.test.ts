import { describe, expect, it } from "vitest";
import { noticeText } from "./linkNotice";

describe("the notice for a link the viewer could not open as asked", () => {
  it("says nothing when it opened where it was asked", () => {
    expect(noticeText({}, "UTC")).toBeNull();
  });

  it("names a run no longer offered, the run shown and the moment shown", () => {
    const text = noticeText(
      { run: { asked: "2026-02-28T00:00:00Z", shown: "2026-03-01T06:00:00+00:00", at: "2026-03-01T12:00:00+00:00" } },
      "UTC",
    );
    expect(text).toBe("The Sat 28 Feb 00Z run is no longer available. Showing Sun 1 Mar 06Z at Sun 1 · 12:00 UTC.");
  });

  it("names a time the run does not hold, and the nearest one shown, in the visitor's zone", () => {
    const text = noticeText(
      { time: { asked: "2026-03-04T00:00:00Z", shown: "2026-03-01T06:00:00+00:00" } },
      "Africa/Nairobi",
    );
    expect(text).toBe("Wed 4 · 03:00 UTC+3 is not in this run. Showing the nearest time, Sun 1 · 09:00 UTC+3.");
  });

  it("says the run once when both the run and the time moved", () => {
    const text = noticeText(
      {
        run: { asked: "2026-02-28T00:00:00Z", shown: "2026-03-01T06:00:00+00:00" },
        time: { asked: "2026-02-28T06:00:00Z", shown: "2026-03-01T06:00:00+00:00" },
      },
      "UTC",
    );
    expect(text).toBe("The Sat 28 Feb 00Z run is no longer available. Showing Sun 1 Mar 06Z at Sun 1 · 06:00 UTC.");
  });

  it("names a model or a quantity it could not show, before the run", () => {
    expect(noticeText({ model: { asked: "gone", shown: "ECMWF IFS" } }, "UTC")).toBe(
      "The model “gone” is not available here. Showing ECMWF IFS.",
    );
    expect(
      noticeText(
        {
          quantity: { asked: "Rainfall", shown: "2 m temperature" },
          time: { asked: "2026-03-04T00:00:00Z", shown: "2026-03-01T06:00:00+00:00" },
        },
        "UTC",
      ),
    ).toBe(
      "Rainfall is not drawn for this model. Showing 2 m temperature. Wed 4 · 00:00 UTC is not in this run. " +
        "Showing the nearest time, Sun 1 · 06:00 UTC.",
    );
  });
});
