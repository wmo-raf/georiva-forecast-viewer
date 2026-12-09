import { shallowRef, type ShallowRef } from "vue";

/** The point under the pointer, keyed by timestamp so a resize never moves it to another step. */
export interface HoverState {
  /** Epoch ms of the hovered point, or null when nothing is hovered. */
  t: ShallowRef<number | null>;
  clientX: ShallowRef<number>;
  clientY: ShallowRef<number>;
  set: (t: number, clientX: number, clientY: number) => void;
  clear: () => void;
}

export function createHoverState(): HoverState {
  const t = shallowRef<number | null>(null);
  const clientX = shallowRef(0);
  const clientY = shallowRef(0);
  return {
    t,
    clientX,
    clientY,
    set(nextT, x, y) {
      t.value = nextT;
      clientX.value = x;
      clientY.value = y;
    },
    clear() {
      t.value = null;
    },
  };
}
