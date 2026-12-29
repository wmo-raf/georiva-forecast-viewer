import { describe, expect, it } from "vitest";
import { type CompareLink, readCompareLink, writeCompareLink } from "./compareLink";
import { writeDeepLink } from "./deepLink";
import { noticeText } from "./linkNotice";

const link: CompareLink = {
  models: [
    { model: "gfs", run: null },
    { model: "aifs", run: "2026-12-28T18:00:00Z" },
  ],
  quantity: "t2m",
  time: "2026-12-30T12:00:00Z",
  layout: "lead",
  run: null,
};

describe("a comparison's address", () => {
  it("reads back as it was written, in characters a person can read", () => {
    const search = writeCompareLink("?theme=x&overlay=wind&run=2026-12-01T00:00:00Z", link);
    expect(search).toContain("compare=gfs,aifs@2026-12-28T18:00:00Z");
    expect(search).toContain("theme=x");
    expect(search).not.toContain("overlay");
    expect(search).not.toMatch(/[?&]run=/);
    expect(readCompareLink(search)).toEqual(link);
  });

  it("names its reference as the model, for where models cannot be compared", () => {
    expect(new URLSearchParams(writeCompareLink("", link)).get("source")).toBe("gfs");
  });

  it("keeps the address's time while its own is not known", () => {
    expect(writeCompareLink("?time=2026-12-30T12:00:00Z", { ...link, time: null })).toContain("time=2026-12-30T12:00:00Z");
  });

  it("is gone from the address of one model", () => {
    const search = writeDeepLink(writeCompareLink("", link), { source: "gfs", quantity: "t2m", wind: false });
    expect(readCompareLink(search)).toBeNull();
    expect(search).not.toContain("layout");
  });

  it("takes four models at most, each once, and nothing that is not one", () => {
    const read = readCompareLink("?compare=a,b,a,,c@nonsense,d,e&layout=diagonal");
    expect(read?.models.map((m) => m.model)).toEqual(["a", "b", "c", "d"]);
    expect(read?.models[2].run).toBeNull();
    expect(read?.layout).toBeNull();
    expect(readCompareLink("?source=a")).toBeNull();
  });
});

describe("the notice for a comparison's address", () => {
  it("says why it opened as one model", () => {
    expect(noticeText({ comparison: { single: { why: "phone", shown: "GFS" } } }, "UTC")).toBe(
      "Models can be compared on a larger screen only. Showing GFS.",
    );
  });
  it("says which models, runs and time it does not have", () => {
    const text = noticeText(
      {
        comparison: {
          left: ["old"],
          runs: [{ model: "GFS", asked: "2026-12-20T00:00:00Z", shown: "2026-12-28T18:00:00Z" }],
          time: { asked: "2026-12-30T13:00:00Z", shown: "2026-12-30T12:00:00Z" },
        },
      },
      "UTC",
    );
    expect(text).toContain("“old” is not available here, and left out.");
    expect(text).toContain("The Sun 20 Dec 00Z run of GFS is no longer available. Showing Mon 28 Dec 18Z.");
    expect(text).toContain("Showing the nearest time, Wed 30 · 12:00 UTC.");
  });
});
