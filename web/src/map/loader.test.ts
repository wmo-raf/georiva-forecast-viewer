/** What the loader fetches, in what order, and what it lets go. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Body } from "./texture";

interface Asked {
  signal: AbortSignal;
  land(cache?: string, bytes?: number): Promise<void>;
  fail(): Promise<void>;
}
const asked = new Map<string, Asked>();
const order: string[] = [];
const read = vi.fn();
const flush = () => new Promise<void>((resolve) => setTimeout(resolve));

vi.mock("./texture", () => ({
  fetchBody: (url: string, signal: AbortSignal) =>
    new Promise<Body>((resolve, reject) => {
      order.push(url);
      signal.addEventListener("abort", () => reject(new Error("aborted")));
      asked.set(url, {
        signal,
        land: (cache = "public, immutable", bytes = 10) => {
          resolve({ blob: new Blob([new Uint8Array(bytes)], { type: "image/png" }), headers: new Headers({ "Cache-Control": cache }) });
          return flush();
        },
        fail: () => {
          reject(new Error("500"));
          return flush();
        },
      });
    }),
  readTexture: async (body: Body) => read(body),
}));

const { AT_ONCE, Loader } = await import("./loader");
let loader: InstanceType<typeof Loader>;
const steps = (...urls: string[]) => urls.map((url) => [url]);

beforeEach(() => {
  asked.clear();
  order.length = 0;
  read.mockReset().mockReturnValue({});
  loader = new Loader(() => 25);
});

describe("loading ahead", () => {
  it("takes the soonest first, a few at once", async () => {
    loader.want("v", steps("a", "b", "c", "d", "e", "f"));
    expect(order).toEqual(["a", "b", "c", "d"]);
    expect(order).toHaveLength(AT_ONCE);
    await asked.get("b")!.land();
    expect(order[4]).toBe("e");
    expect(loader.settled("b")).toBe(true);
    expect(loader.settled("a")).toBe(false);
  });

  it("drops what a new list no longer holds, and keeps what it does", () => {
    loader.want("v", steps("a", "b"));
    loader.want("v", steps("b", "c"));
    expect(asked.get("a")!.signal.aborted).toBe(true);
    expect(asked.get("b")!.signal.aborted).toBe(false);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("tries a failed one once more, then gives it up until forgiven", async () => {
    loader.want("v", steps("a"));
    await asked.get("a")!.fail();
    expect(order).toEqual(["a", "a"]);
    expect(loader.settled("a")).toBe(false);
    await asked.get("a")!.fail();
    expect(order).toHaveLength(2);
    expect(loader.settled("a")).toBe(true);
    loader.forgive();
    expect(loader.settled("a")).toBe(false);
  });

  it("decodes only the next few", async () => {
    loader.want("v", steps("a", "b", "c", "d"));
    for (const url of ["a", "b", "c", "d"]) await asked.get(url)!.land();
    expect(read).toHaveBeenCalledTimes(3);
    await loader.texture("raster", "a");
    expect(read).toHaveBeenCalledTimes(3);
  });
});

describe("a map's own frame", () => {
  it("shares a fetch already under way", async () => {
    loader.want("v", steps("a"));
    const shown = loader.texture("raster", "a");
    expect(order).toEqual(["a"]);
    loader.want("v", []);
    expect(asked.get("a")!.signal.aborted).toBe(false);
    await asked.get("a")!.land();
    await expect(shown).resolves.toBeDefined();
  });

  it("starts at once however much is loading, and lets the frame before it go", async () => {
    loader.want("v", steps("a", "b", "c", "d", "e"));
    const first = loader.texture("raster", "x");
    first.catch(() => {});
    expect(order).toContain("x");
    loader.texture("raster", "y").catch(() => {});
    expect(asked.get("x")!.signal.aborted).toBe(true);
    await expect(first).rejects.toThrow("aborted");
  });

  it("asks again for one that failed", async () => {
    const first = loader.texture("raster", "a");
    first.catch(() => {});
    await asked.get("a")!.fail();
    await expect(first).rejects.toThrow("500");
    const again = loader.texture("raster", "a");
    await asked.get("a")!.land();
    await expect(again).resolves.toBeDefined();
  });
});

describe("what is kept", () => {
  it("is the latest that fit, and always what is needed", async () => {
    loader.want("v", steps("a", "b", "c"));
    for (const url of ["a", "b", "c"]) await asked.get(url)!.land();
    expect(["a", "b", "c"].map((url) => loader.settled(url))).toEqual([true, true, true]);
    loader.want("v", steps("c"));
    expect(["a", "b", "c"].map((url) => loader.settled(url))).toEqual([false, true, true]);
  });

  it("is not an answer whose address does not name its data", async () => {
    loader.want("v", steps("a"));
    await asked.get("a")!.land("no-store");
    expect(loader.settled("a")).toBe(true);
    loader.want("v", []);
    expect(loader.settled("a")).toBe(false);
  });
});
