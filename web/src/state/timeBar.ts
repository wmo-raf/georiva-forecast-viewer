/**
 * What the time bar (`DayStrip.vue`) reads and moves: the steps on offer, the
 * one on screen, and playback. The single view's are the store's; a
 * comparison's are the times its models share (`compareStore.ts`).
 */
import { computed, type Ref } from "vue";
import { useViewer } from "./store";

export interface TimeBar {
  times: Readonly<Ref<string[]>>;
  time: Readonly<Ref<string | null>>;
  step: Readonly<Ref<number>>;
  playing: Readonly<Ref<boolean>>;
  /** The steps are those of what is on screen, not of what it is moving from. */
  current: Readonly<Ref<boolean>>;
  /** Nothing is coming: the placeholders stop promising. */
  stalled: Readonly<Ref<boolean>>;
  setStep(index: number): void;
  setPlaying(playing: boolean): void;
  advance(): void;
}

export function viewerTimeBar(): TimeBar {
  const viewer = useViewer();
  return {
    times: viewer.times,
    time: viewer.time,
    step: computed(() => viewer.state.step),
    playing: computed(() => viewer.state.playing),
    current: viewer.timelineCurrent,
    stalled: viewer.stalled,
    setStep: viewer.setStep,
    setPlaying: viewer.setPlaying,
    advance: viewer.advance,
  };
}
