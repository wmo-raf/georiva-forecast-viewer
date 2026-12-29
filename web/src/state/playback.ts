/**
 * Playback that loads ahead of itself, for the single view and a comparison
 * alike.
 *
 * Play waits until `START` steps are loaded, then keeps `AHEAD` steps loaded
 * beyond the one on screen. Where it catches up with the loading it holds the
 * frame and waits for `START` steps again, as a video does: no step is skipped,
 * and none is shown slower than the rest. A step counts once everything drawn
 * at it is in, or has failed, so nothing on screen lags and nothing holds
 * playback for good.
 *
 * The steps ahead follow playback round its loop, so going back to now is a
 * step like any other. Paused, the next `START` are still finished, for a Play
 * that goes on at once, until something else is looked at. Nothing is
 * loaded ahead before the first Play, nor while the page is hidden.
 */
import { computed, ref, watch, type Ref } from "vue";
import type { Loader } from "../map/loader";
import { playNext } from "./now";

export const START = 8;
export const AHEAD = 24;
export const AHEAD_PHONE = 12;

/** The steps playback shows from `current` on, that one first: at most `count`, and none twice. */
export function stepsAhead(times: string[], current: number, count: number, now: Date): number[] {
  const steps: number[] = [];
  const seen = new Set<number>();
  for (let step = current; steps.length < count && step < times.length && !seen.has(step); step = playNext(times, step, now)) {
    seen.add(step);
    steps.push(step);
  }
  return steps;
}

/** A stretch of the run, from one step to another. */
export type Stretch = [from: number, to: number];

/** Steps in playback's order as stretches of the run: two where they go round its end. */
export function stretches(steps: number[]): Stretch[] {
  const found: Stretch[] = [];
  for (const step of steps) {
    const last = found[found.length - 1];
    if (last && step === last[1] + 1) last[1] = step;
    else found.push([step, step]);
  }
  return found.filter(([from, to]) => to > from);
}

const hidden = ref(typeof document !== "undefined" && document.hidden);
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => (hidden.value = document.hidden));
}

export interface Playing {
  /** Names the view to the loader. */
  view: string;
  loader: Loader;
  /** This view is the one on the page. */
  shown: () => boolean;
  phone: Readonly<Ref<boolean>>;
  playing: Readonly<Ref<boolean>>;
  times: Readonly<Ref<string[]>>;
  step: Readonly<Ref<number>>;
  setStep: (index: number) => void;
  /** Everything drawn at a step; null while that is not known yet. */
  addressesAt: (index: number) => string[] | null;
  /** What is played, but for the step: when it changes, playback waits for the new one. */
  subject: () => string;
}

export function createPlayback(view: Playing) {
  const { loader, playing, times, step } = view;
  /** Play has been pressed: from then on it matters what is loaded. */
  const used = ref(false);
  const filling = ref(false);
  /** Paused, and nothing else looked at since. */
  const resting = ref(false);

  const ahead = computed(() => {
    if (!used.value || !view.shown()) return [];
    const count = 1 + (view.phone.value ? AHEAD_PHONE : AHEAD);
    return stepsAhead(times.value, step.value, count, new Date()).map((index) => ({ index, urls: view.addressesAt(index) }));
  });

  const loaded = (urls: string[] | null) => !!urls && urls.every((url) => loader.settled(url));

  /** The steps loaded without a gap, from the one on screen. */
  const run = computed(() => {
    const gap = ahead.value.findIndex(({ urls }) => !loaded(urls));
    return gap === -1 ? ahead.value : ahead.value.slice(0, gap);
  });
  const enough = computed(() => run.value.length > 0 && run.value.length >= Math.min(START, ahead.value.length));

  const wanted = computed(() => {
    if (hidden.value || !(playing.value || resting.value)) return [];
    return ahead.value.slice(0, playing.value ? undefined : START).map(({ urls }) => urls ?? []);
  });

  // At once, so that it never reads as moving before it has begun to wait.
  watch(
    playing,
    (on) => {
      resting.value = !on;
      if (!on) return;
      loader.forgive();
      used.value = true;
      filling.value = true;
    },
    { flush: "sync" },
  );
  watch([step, view.subject], ([, subject], [, before]) => {
    if (!playing.value) resting.value = false;
    else if (subject !== before) filling.value = true;
  });
  watch(wanted, (steps) => loader.want(view.view, steps));
  watch([filling, enough], () => {
    if (enough.value) filling.value = false;
  });

  /** The next step, once it is loaded; until then the frame is held. */
  function advance() {
    const next = ahead.value[1];
    if (!next) return;
    if (loaded(next.urls)) view.setStep(next.index);
    else filling.value = true;
  }

  return {
    /** Playing, and not waiting for anything. */
    moving: computed(() => playing.value && !filling.value && !hidden.value),
    waiting: computed(() => playing.value && filling.value),
    /** What is loaded from the step on screen on; none where nothing drawn is loaded by the step. */
    loaded: computed(() => (run.value.some(({ urls }) => urls?.length) ? stretches(run.value.map(({ index }) => index)) : [])),
    advance,
  };
}
