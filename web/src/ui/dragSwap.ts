/**
 * Dragging one of several boxes onto another, by mouse, pen or finger.
 *
 * The order changes only at the drop: until then the caller draws what is held
 * (`held`), how far it was carried (`by`) and what it is over (`over`). A press becomes a drag only once it
 * has travelled, so a button in the handle still takes its click; the click a
 * browser sends after a drag is swallowed. Escape, or the browser taking the
 * pointer back, drops nothing.
 */
import { ref, shallowRef } from "vue";

/** How far a press travels before it is a drag, in pixels. */
export const THRESHOLD = 6;

/** Where a box stands on the page, before anything moves it. */
export interface Slot {
  key: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The slot a point is in. Asked of the slots rather than of the page: a box that
 * has moved aside is no longer under the pointer, and must not come back for it.
 */
export function slotAt(slots: Slot[], x: number, y: number): Slot | null {
  return slots.find((s) => x >= s.x && y >= s.y && x < s.x + s.width && y < s.y + s.height) ?? null;
}

/** `boxAt` finds the box under a point that `key` may be dropped on, or null. */
export function useDragSwap(boxAt: (x: number, y: number, key: number) => number | null, drop: (key: number, onto: number) => void) {
  const held = ref<number | null>(null);
  const over = ref<number | null>(null);
  const by = shallowRef({ x: 0, y: 0 });
  let pressed: { key: number; pointer: number; x: number; y: number } | null = null;

  function onMove(event: PointerEvent) {
    if (!pressed || event.pointerId !== pressed.pointer) return;
    const { clientX: x, clientY: y } = event;
    if (held.value === null && Math.hypot(x - pressed.x, y - pressed.y) < THRESHOLD) return;
    by.value = { x: x - pressed.x, y: y - pressed.y };
    held.value = pressed.key;
    over.value = boxAt(x, y, pressed.key);
  }

  function onUp(event: PointerEvent) {
    if (!pressed || event.pointerId !== pressed.pointer) return;
    const [key, onto] = [held.value, over.value];
    if (key !== null) swallowClick();
    cancel();
    if (key !== null && onto !== null) drop(key, onto);
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || held.value === null) return;
    // Escape gives up the drag, and nothing else on the page.
    event.stopPropagation();
    swallowClick(true);
    cancel();
  }

  function onCancel(event: PointerEvent) {
    if (event.pointerId === pressed?.pointer) cancel();
  }

  /** The click after a drag comes with the release: at once, or, once Escape gave up the drag, whenever that is. */
  function swallowClick(untilRelease = false) {
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    const stop = () => setTimeout(() => window.removeEventListener("click", swallow, true));
    if (untilRelease) window.addEventListener("pointerup", stop, { capture: true, once: true });
    else stop();
  }

  function start(key: number, event: PointerEvent) {
    if (pressed || !event.isPrimary || event.button !== 0) return;
    pressed = { key, pointer: event.pointerId, x: event.clientX, y: event.clientY };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
  }

  /** Lets go of whatever is held, dropping nothing. */
  function cancel() {
    pressed = null;
    held.value = null;
    over.value = null;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
  }

  return { held, over, by, start, cancel };
}
