/**
 * Every texture and areas document the maps draw, fetched in one place: the
 * one a map wants now, and the ones playback will want next.
 *
 * What is kept is the answer as it came, a few hundred kilobytes. Decoded, a
 * texture is a few megabytes to a few tens, so only the next few are.
 *
 * - A map **demands** the frame it is to show (`texture`, `json`). That starts
 *   at once, and a later demand from the same map lets the earlier one go.
 * - A view **wants** the steps around its own (`want`), soonest first, a few at
 *   a time, so the browser's few connections to the host are never all taken,
 *   and as far as its `Limits` in bytes go. A new list replaces the old, and
 *   what is on its way for no one is aborted.
 */
import { ref } from "vue";
import { useLayout } from "../ui/layout";
import { type Body, fetchBody, readTexture, type Texture } from "./texture";

/** A fetch ahead of its step is tried this often; its map asks once more when it gets there. */
const ATTEMPTS = 2;
/** The steps kept decoded: the one on screen and the two after it. */
const DECODED = 3;
export const MB = 1024 * 1024;

/** How much of what a view wants is fetched. */
export interface Limits {
  /** Fetches under way at one time, those the maps asked for included. */
  atOnce: number;
  /** The most to have loaded beyond the step on screen. */
  bytes: number;
  /** The steps fetched however large they are, the one on screen included. */
  atLeast: number;
}

interface Want {
  steps: string[][];
  limits: Limits;
}

interface Fetching {
  body: Promise<Body>;
  controller: AbortController;
}

/** Only an address that names its data may be answered from here once nobody is waiting for it. */
const lasting = (body: Body) => (body.headers.get("Cache-Control") ?? "").includes("immutable");

export class Loader {
  /** Least recently used first. */
  private held = new Map<string, Body>();
  private fetching = new Map<string, Fetching>();
  private failures = new Map<string, number>();
  private decoded = new Map<string, Promise<Texture>>();
  /** By view: the addresses of each step, the one on screen first. */
  private wants = new Map<string, Want>();
  /** By map: the address it shows, or waits for. */
  private demands = new Map<string, string>();
  private needed = new Set<string>();
  private near = new Set<string>();
  /** Counts what `settled` answers from, so that a computed asking it is asked again. */
  private changes = ref(0);

  constructor(private budget: () => number) {}

  async texture(owner: string, url: string): Promise<Texture> {
    return this.decode(url, await this.demand(owner, url));
  }

  async json<T>(owner: string, url: string): Promise<T> {
    const { blob } = await this.demand(owner, url);
    return JSON.parse(await blob.text()) as T;
  }

  /** The map shows nothing any more. */
  release(owner: string) {
    if (this.demands.delete(owner)) this.settle();
  }

  want(view: string, steps: string[][], limits: Limits) {
    if (steps.length) this.wants.set(view, { steps, limits });
    else if (!this.wants.delete(view)) return;
    this.settle();
  }

  /** Here, or given up on: either way nothing is gained by waiting for it. */
  settled(url: string): boolean {
    void this.changes.value;
    return this.held.has(url) || (this.failures.get(url) ?? 0) >= ATTEMPTS;
  }

  /** What failed may be tried again. */
  forgive() {
    this.failures.clear();
    this.changes.value++;
  }

  private demand(owner: string, url: string): Promise<Body> {
    this.demands.set(owner, url);
    const held = this.held.get(url);
    if (held) {
      this.held.delete(url);
      this.held.set(url, held);
    }
    const body = held ? Promise.resolve(held) : (this.fetching.get(url) ?? this.start(url)).body;
    this.settle();
    return body;
  }

  /** Brings everything in line with what is needed now. */
  private settle() {
    const views = [...this.wants.values()].map(({ steps }) => steps);
    this.needed = new Set([...this.demands.values(), ...views.flat(2)]);
    this.near = new Set(views.flatMap((steps) => steps.slice(0, DECODED).flat()));
    for (const [url, { controller }] of this.fetching) {
      if (this.needed.has(url)) continue;
      this.fetching.delete(url);
      controller.abort();
    }
    for (const url of this.decoded.keys()) if (!this.near.has(url)) this.decoded.delete(url);
    this.prune();
    this.decodeNear();
    this.fill();
  }

  /** Starts what is wanted next, as far as there is room. */
  private fill() {
    for (const want of this.wants.values()) {
      for (const url of want.steps.slice(0, this.reach(want)).flat()) {
        if (this.fetching.size >= want.limits.atOnce) break;
        if (!this.fetching.has(url) && !this.settled(url)) this.start(url);
      }
    }
  }

  /**
   * How many of a view's steps fit its limits. One not here yet is taken to be
   * as large as its like at the other steps, the raster as the rasters and the
   * wind as the winds; until any is here, only `atLeast` steps are fetched.
   */
  private reach({ steps, limits }: Want): number {
    const sizeOf = (url: string) => this.held.get(url)?.blob.size;
    const mean = (urls: string[]) => {
      const sizes = urls.map(sizeOf).filter((size) => size !== undefined);
      return sizes.length ? sizes.reduce((sum, size) => sum + size, 0) / sizes.length : null;
    };
    const overall = mean(steps.flat()) ?? Infinity;
    const like: (number | null)[] = [];
    const guess = (place: number) => {
      if (like[place] === undefined) like[place] = mean(steps.flatMap((urls) => urls[place] ?? []));
      return like[place] ?? overall;
    };
    // One document can serve several steps, and is loaded once.
    const counted = new Set(steps[0]);
    let bytes = 0;
    for (let step = 1; step < steps.length; step++) {
      steps[step].forEach((url, place) => {
        if (counted.has(url)) return;
        counted.add(url);
        bytes += sizeOf(url) ?? (this.settled(url) ? 0 : guess(place));
      });
      if (bytes > limits.bytes && step >= limits.atLeast) return step;
    }
    return steps.length;
  }

  private start(url: string): Fetching {
    const controller = new AbortController();
    const body = fetchBody(url, controller.signal).then(
      (answer) => {
        if (this.fetching.get(url) === entry) this.land(url, answer);
        return answer;
      },
      (error) => {
        if (this.fetching.get(url) === entry) {
          this.fetching.delete(url);
          this.failures.set(url, (this.failures.get(url) ?? 0) + 1);
          this.changes.value++;
          this.fill();
        }
        throw error;
      },
    );
    // Fetched ahead, nobody may be listening: its map asks for itself.
    body.catch(() => {});
    const entry = { body, controller };
    this.fetching.set(url, entry);
    return entry;
  }

  private land(url: string, body: Body) {
    this.fetching.delete(url);
    this.failures.delete(url);
    this.held.set(url, body);
    this.changes.value++;
    this.prune();
    this.decodeNear();
    this.fill();
  }

  private prune() {
    let size = 0;
    for (const { blob } of this.held.values()) size += blob.size;
    const budget = this.budget();
    for (const [url, body] of this.held) {
      if (this.needed.has(url) || (lasting(body) && size <= budget)) continue;
      size -= body.blob.size;
      this.held.delete(url);
      this.changes.value++;
    }
  }

  private decodeNear() {
    for (const url of this.near) {
      const body = this.held.get(url);
      // One that cannot be read is said by the map that shows it.
      if (body?.blob.type.startsWith("image/")) this.decode(url, body).catch(() => {});
    }
  }

  private decode(url: string, body: Body): Promise<Texture> {
    let texture = this.decoded.get(url);
    if (!texture) {
      texture = readTexture(body);
      if (this.near.has(url)) this.decoded.set(url, texture);
    }
    return texture;
  }
}

/** The page's one loader. Beyond what is needed it keeps the latest answers, fewer on a phone. */
export const loader = new Loader(() => (useLayout().phone.value ? 48 : 128) * MB);
