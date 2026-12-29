// @vitest-environment jsdom
/** When playback moves, when it waits, and what it asks to have loaded. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref, shallowReactive } from "vue";
import type { Limits, Loader } from "../map/loader";
import { AHEAD, AHEAD_PHONE, createPlayback, REST_MS, START, stepsAhead, stretches } from "./playback";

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
  let limits: Limits;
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
    vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout", "clearTimeout"] });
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
        want: (_: string, steps: string[][], within: Limits) => {
          wanted = steps.flat();
          limits = within;
        },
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

  it("waits for enough, then moves", async () => {
    await play(true);
    expect(limits.atOnce).toBe(4);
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

  describe("by hand", () => {
    const at = (...steps: number[]) => steps.map((i) => `${subject.value}/${i}`);
    const jump = async (to: number) => {
      step.value = to;
      await nextTick();
    };
    const nudge = async (delta: 1 | -1) => {
      playback.nudge(delta);
      await nextTick();
    };

    it("loads the next two on opening, once the one on screen is in", async () => {
      expect(wanted).toEqual([]);
      await load(0, 0);
      expect(wanted).toEqual(at(0, 1, 2));
      expect(limits.atOnce).toBe(2);
      expect(playback.loaded.value).toEqual([]);
    });

    it("loads on in the direction of the step buttons, and one behind", async () => {
      await load(0, 30);
      await jump(20);
      await nudge(1);
      expect(wanted).toEqual(at(21, 22, 23, 24, 25, 20));
      await nudge(-1);
      expect(wanted).toEqual(at(20, 19, 18, 17, 16, 21));
    });

    it("loads around a jump only once it has rested", async () => {
      await load(0, 40);
      await jump(20);
      vi.advanceTimersByTime(REST_MS - 100);
      await jump(30);
      vi.advanceTimersByTime(REST_MS - 100);
      await nextTick();
      expect(wanted).toEqual([]);
      vi.advanceTimersByTime(100);
      await nextTick();
      expect(wanted).toEqual(at(30, 31, 32, 29));
    });

    it("stays inside the run", async () => {
      await load(0, 59);
      await jump(58);
      await nudge(1);
      expect(wanted).toEqual(at(59, 58));
      await nudge(1);
      expect(step.value).toBe(59);
    });

    it("starts again with another layer", async () => {
      await load(0, 5);
      await nudge(1);
      subject.value = "rain";
      await nextTick();
      expect(wanted).toEqual([]);
      await load(1, 1);
      expect(wanted).toEqual(at(1, 2, 3));
    });

    it("guesses nothing where data is to be spared, but still plays", async () => {
      Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
      try {
        await load(0, 0);
        expect(wanted).toEqual([]);
        await play(true);
        expect(wanted).toHaveLength(AHEAD + 1);
      } finally {
        Reflect.deleteProperty(navigator, "connection");
      }
    });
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
