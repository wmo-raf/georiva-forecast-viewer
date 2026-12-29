// @vitest-environment jsdom
/** When playback moves, when it waits, and what it asks to have loaded. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref, shallowReactive } from "vue";
import type { Loader } from "../map/loader";
import { AHEAD, AHEAD_PHONE, createPlayback, START, stepsAhead, stretches } from "./playback";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 29, 6);
const hours = (from: number, count: number) => Array.from({ length: count }, (_, i) => new Date(NOW + (from + i) * HOUR).toISOString());

describe("the steps ahead", () => {
  it("run on to the end, then round from now", () => {
    // Two steps are past: the loop leaves them out.
    expect(stepsAhead(hours(-2, 6), 4, 10, new Date(NOW))).toEqual([4, 5, 2, 3]);
    expect(stepsAhead(hours(-2, 6), 0, 3, new Date(NOW))).toEqual([0, 1, 2]);
    expect(stepsAhead([], 0, 3, new Date(NOW))).toEqual([]);
  });

  it("are one stretch of the run, or two round its end", () => {
    expect(stretches([4, 5, 6])).toEqual([[4, 6]]);
    expect(stretches([4, 5, 2, 3])).toEqual([[4, 5], [2, 3]]);
    expect(stretches([4])).toEqual([]);
  });
});

describe("playback", () => {
  const playing = ref(false);
  const step = ref(0);
  const times = ref<string[]>([]);
  const phone = ref(false);
  const subject = ref("t2m");
  const known = ref(true);
  let done: Set<string>;
  let wanted: string[];
  let playback: ReturnType<typeof createPlayback>;

  const load = async (from: number, to: number) => {
    for (let i = from; i <= to; i++) done.add(`${subject.value}/${i}`);
    await nextTick();
  };
  const play = async (on: boolean) => {
    playing.value = on;
    await nextTick();
  };

  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    Object.assign(playing, { value: false });
    step.value = 0;
    times.value = hours(0, 60);
    phone.value = false;
    subject.value = "t2m";
    known.value = true;
    done = shallowReactive(new Set<string>());
    wanted = [];
    await nextTick();
    playback = createPlayback({
      view: "test",
      loader: {
        settled: (url: string) => done.has(url),
        want: (_: string, steps: string[][]) => (wanted = steps.flat()),
        forgive: () => {},
      } as unknown as Loader,
      shown: () => true,
      phone,
      playing,
      times,
      step,
      setStep: (index) => (step.value = index),
      addressesAt: (index) => (known.value ? [`${subject.value}/${index}`] : null),
      subject: () => subject.value,
    });
  });

  it("loads nothing before Play, then waits for enough and moves", async () => {
    step.value = 1;
    await nextTick();
    expect(wanted).toEqual([]);
    step.value = 0;
    await play(true);
    expect(wanted).toHaveLength(AHEAD + 1);
    await load(0, START - 2);
    expect([playback.waiting.value, playback.moving.value]).toEqual([true, false]);
    await load(START - 1, START - 1);
    expect([playback.waiting.value, playback.moving.value]).toEqual([false, true]);
    expect(playback.loaded.value).toEqual([[0, START - 1]]);
  });

  it("holds the frame where it catches up, until as many are loaded again", async () => {
    await play(true);
    await load(0, 7);
    step.value = 7;
    await nextTick();
    playback.advance();
    await nextTick();
    expect(step.value).toBe(7);
    expect(playback.waiting.value).toBe(true);
    await load(8, 13);
    expect(playback.waiting.value).toBe(true);
    await load(14, 14);
    playback.advance();
    expect(step.value).toBe(8);
  });

  it("does not wait for more steps than there are", async () => {
    times.value = hours(0, 3);
    await play(true);
    await load(0, 2);
    expect(playback.moving.value).toBe(true);
    step.value = 2;
    await nextTick();
    playback.advance();
    expect(step.value).toBe(0);
  });

  it("finishes the next few once paused, until another step is looked at", async () => {
    await play(true);
    await play(false);
    expect(wanted).toHaveLength(START);
    step.value = 20;
    await nextTick();
    expect(wanted).toEqual([]);
  });

  it("drops them at once where a drag both pauses it and moves", async () => {
    await play(true);
    playing.value = false;
    step.value = 20;
    await nextTick();
    expect(wanted).toEqual([]);
  });

  it("waits for what replaced the layer it was playing", async () => {
    await play(true);
    await load(0, 24);
    expect(playback.moving.value).toBe(true);
    subject.value = "rain";
    await nextTick();
    expect(playback.waiting.value).toBe(true);
    expect(wanted[0]).toBe("rain/0");
    await load(0, 7);
    expect(playback.moving.value).toBe(true);
  });

  it("waits while it is not known what a step draws", async () => {
    known.value = false;
    await play(true);
    expect(playback.waiting.value).toBe(true);
    known.value = true;
    await load(0, 7);
    expect(playback.moving.value).toBe(true);
  });

  it("stays less far ahead on a phone", async () => {
    phone.value = true;
    await play(true);
    expect(wanted).toHaveLength(AHEAD_PHONE + 1);
  });

  it("stops, and stops loading, while the page is hidden", async () => {
    await play(true);
    await load(0, 24);
    const hide = async (on: boolean) => {
      Object.defineProperty(document, "hidden", { configurable: true, value: on });
      document.dispatchEvent(new Event("visibilitychange"));
      await nextTick();
    };
    await hide(true);
    expect(playback.moving.value).toBe(false);
    expect(wanted).toEqual([]);
    await hide(false);
    expect(playback.moving.value).toBe(true);
    expect(wanted).toHaveLength(AHEAD + 1);
  });
});
