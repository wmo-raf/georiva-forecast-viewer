/**
 * The steps loaded before they are asked for, for the single view and a
 * comparison alike: ahead of playback, and around a step looked at by hand.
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
 * that goes on at once, until something else is looked at.
 *
 * By hand, a few steps are loaded once the one on screen is: the next ones on
 * opening, those on either side after a jump, and after a step button more in
 * the direction it went. It is a guess, so it is a small one, and none is made
 * for a visitor whose browser says to spare their data.
 *
 * Nothing is loaded while the page is hidden.
 */
import { computed, ref, watch, type Ref } from "vue";
import { type Limits, type Loader, MB } from "../map/loader";
import { playNext } from "./now";

export const START = 8;
export const AHEAD = 24;
export const AHEAD_PHONE = 12;

/** What is loaded by hand, as steps from the one on screen, soonest first. */
const OPENED = [1, 2];
const LANDED = [1, 2, -1];
const FORWARD = [1, 2, 3, 4, -1];
const BACK = FORWARD.map((offset) => -offset);
/** A jump may be one of many in a drag: only where it rests is it worth loading around. */
export const REST_MS = 500;

const playingLimits = (phone: boolean): Limits => ({ atOnce: 4, bytes: (phone ? 30 : 80) * MB, atLeast: START });
const browsingLimits = (phone: boolean): Limits => ({ atOnce: 2, bytes: (phone ? 6 : 15) * MB, atLeast: 2 });

/** The browser says data is dear or slow. Safari and Firefox never do. */
function sparing(): boolean {
  const connection = typeof navigator === "undefined" ? undefined : (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!connection?.saveData || !!connection?.effectiveType?.endsWith("2g");
}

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

  /** The steps to load around the one on screen, and whether it has been stayed at. */
  const around = ref(OPENED);
  const settled = ref(true);
  let rest: ReturnType<typeof setTimeout> | undefined;
  let nudged = 0;

  /** Only once all that is on screen is in, so that none of it waits for a guess. */
  const browsed = computed(() => {
    if (!view.shown() || !settled.value || sparing()) return [];
    const here = view.addressesAt(step.value);
    if (!here?.length || !loaded(here)) return [];
    const near = around.value.map((offset) => step.value + offset).filter((index) => index >= 0 && index < times.value.length);
    return [here, ...near.map((index) => view.addressesAt(index) ?? [])];
  });

  const wanted = computed(() => {
    if (hidden.value) return [];
    if (!playing.value && !resting.value) return browsed.value;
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
  watch([step, view.subject, times], ([, subject, run], [, subjectBefore, runBefore]) => {
    const other = subject !== subjectBefore || run !== runBefore;
    const by = nudged;
    nudged = 0;
    if (playing.value) {
      if (subject !== subjectBefore) filling.value = true;
      return;
    }
    resting.value = false;
    around.value = other ? OPENED : by > 0 ? FORWARD : by < 0 ? BACK : LANDED;
    clearTimeout(rest);
    settled.value = other || by !== 0;
    if (!settled.value) rest = setTimeout(() => (settled.value = true), REST_MS);
  });
  watch(
    wanted,
    (steps) => {
      const limits = playing.value || resting.value ? playingLimits : browsingLimits;
      loader.want(view.view, steps, limits(view.phone.value));
    },
    { immediate: true },
  );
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

  /** One step on or back by hand, which is likely the first of several. */
  function nudge(delta: 1 | -1) {
    const index = step.value + delta;
    if (index < 0 || index >= times.value.length) return;
    nudged = delta;
    view.setStep(index);
  }

  return {
    /** Playing, and not waiting for anything. */
    moving: computed(() => playing.value && !filling.value && !hidden.value),
    waiting: computed(() => playing.value && filling.value),
    /** What is loaded from the step on screen on; none where nothing drawn is loaded by the step. */
    loaded: computed(() => (run.value.some(({ urls }) => urls?.length) ? stretches(run.value.map(({ index }) => index)) : [])),
    advance,
    nudge,
  };
}
