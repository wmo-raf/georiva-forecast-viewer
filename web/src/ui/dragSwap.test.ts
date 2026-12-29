// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { slotAt, useDragSwap } from "./dragSwap";

/** A pointer event: jsdom has no constructor for one with coordinates. */
const pointer = (type: string, x: number, y = 0, pointerId = 1) =>
  Object.assign(new MouseEvent(type, { clientX: x, clientY: y, button: 0 }), { pointerId, isPrimary: true }) as unknown as PointerEvent;

let drop: ReturnType<typeof vi.fn<(key: number, onto: number) => void>>;
let drag: ReturnType<typeof useDragSwap>;

beforeEach(() => {
  drop = vi.fn();
  // A box every 100 pixels; box 0 takes nothing, and none is dropped on itself.
  drag = useDragSwap((x, _y, key) => {
    const box = Math.floor(x / 100);
    return box === 0 || box === key ? null : box;
  }, drop);
});
afterEach(async () => {
  drag.cancel();
  // A drag's click is swallowed until the next task: not the next test's.
  await new Promise((resolve) => setTimeout(resolve, 5));
});

const move = (x: number) => window.dispatchEvent(pointer("pointermove", x));
const release = (x: number) => window.dispatchEvent(pointer("pointerup", x));

it("finds the slot under a point, and none in the gaps", () => {
  const slots = [0, 1].map((key) => ({ key, x: key * 110, y: 50, width: 100, height: 40 }));
  expect(slotAt(slots, 115, 60)?.key).toBe(1);
  expect(slotAt(slots, 105, 60)).toBeNull();
  expect(slotAt(slots, 50, 95)).toBeNull();
});

describe("dragging one box onto another", () => {
  it("swaps on the drop, not before", () => {
    drag.start(1, pointer("pointerdown", 150));
    move(250);
    expect([drag.held.value, drag.over.value]).toEqual([1, 2]);
    expect(drag.by.value).toEqual({ x: 100, y: 0 });
    expect(drop).not.toHaveBeenCalled();
    release(250);
    expect(drop).toHaveBeenCalledExactlyOnceWith(1, 2);
    expect(drag.held.value).toBeNull();
  });

  it("leaves a click a click", () => {
    const clicked = vi.fn();
    window.addEventListener("click", clicked, { once: true });
    drag.start(1, pointer("pointerdown", 150));
    move(153);
    expect(drag.held.value).toBeNull();
    release(153);
    window.dispatchEvent(new MouseEvent("click"));
    expect(clicked).toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();
  });

  it("swallows the click that follows a drag, and only that one", async () => {
    const clicked = vi.fn();
    document.body.addEventListener("click", clicked);
    drag.start(1, pointer("pointerdown", 150));
    move(190);
    release(190);
    document.body.click();
    expect(clicked).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 5));
    document.body.click();
    expect(clicked).toHaveBeenCalledOnce();
  });

  it("drops nothing on a box that takes nothing", () => {
    drag.start(1, pointer("pointerdown", 150));
    move(50);
    expect(drag.over.value).toBeNull();
    release(50);
    expect(drop).not.toHaveBeenCalled();
  });

  it("gives up on Escape, or when the browser takes the pointer", () => {
    drag.start(1, pointer("pointerdown", 150));
    move(250);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(drag.held.value).toBeNull();
    release(250);
    drag.start(1, pointer("pointerdown", 150));
    move(250);
    window.dispatchEvent(pointer("pointercancel", 250));
    release(250);
    expect(drop).not.toHaveBeenCalled();
  });

  it("ignores a second finger", () => {
    drag.start(1, pointer("pointerdown", 150));
    move(250);
    window.dispatchEvent(pointer("pointerup", 350, 0, 2));
    expect(drag.held.value).toBe(1);
  });
});
