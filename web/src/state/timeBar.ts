/**
 * What the time bar (`DayStrip.vue`) reads and moves: the steps on offer, the
 * one on screen, and playback. The single view's are the store's; a
 * comparison's are the times its models share (`compareStore.ts`).
 */
import { computed, type Ref } from "vue";
import { loader } from "../map/loader";
import { useLayout } from "../ui/layout";
import { createPlayback, type Stretch } from "./playback";
import { useViewer } from "./store";

export interface TimeBar {
  times: Readonly<Ref<string[]>>;
  time: Readonly<Ref<string | null>>;
  step: Readonly<Ref<number>>;
  playing: Readonly<Ref<boolean>>;
  /** Playing, and not held for steps still loading. */
  moving: Readonly<Ref<boolean>>;
  /** Playing, but held until enough steps are loaded. */
  waiting: Readonly<Ref<boolean>>;
  /** The steps loaded ahead of the one on screen. */
  loaded: Readonly<Ref<Stretch[]>>;
  /** The steps are those of what is on screen, not of what it is moving from. */
  current: Readonly<Ref<boolean>>;
  /** Nothing is coming: the placeholders stop promising. */
  stalled: Readonly<Ref<boolean>>;
  setStep(index: number): void;
  /** One step on or back: more that way are loaded in turn. */
  nudge(delta: 1 | -1): void;
  setPlaying(playing: boolean): void;
  /** Playback's next step, once it is loaded. */
  advance(): void;
}

const viewer = useViewer();
const step = computed(() => viewer.state.step);
const playing = computed(() => viewer.state.playing);

// For the page's life: the time bar is made anew when a phone is turned, and playback goes on.
const playback = createPlayback({
  view: "single",
  loader,
  shown: () => !viewer.state.comparing,
  phone: useLayout().phone,
  playing,
  times: viewer.times,
  step,
  setStep: viewer.setStep,
  addressesAt: viewer.addressesAt,
  subject: () => viewer.subject.value,
});

export function viewerTimeBar(): TimeBar {
  return {
    times: viewer.times,
    time: viewer.time,
    step,
    playing,
    ...playback,
    current: viewer.timelineCurrent,
    stalled: viewer.stalled,
    setStep: viewer.setStep,
    setPlaying: viewer.setPlaying,
  };
}
