import type { Ref } from "vue";
import type { HoverState } from "./hover";

interface PointerLayout {
  /** viewBox width, in SVG user units. */
  width: number;
}

/**
 * Pointer handlers for an SVG chart. Converts the pointer to SVG user units,
 * asks `timeAtX` which data timestamp is nearest, and publishes it.
 * Pointer events cover mouse, pen and touch; on touch the browser keeps
 * horizontal panning, so a drag scrolls the chart and a tap selects a point.
 */
export function useChartPointer(
  svg: Ref<SVGSVGElement | null>,
  layout: () => PointerLayout | null,
  timeAtX: (svgX: number) => number | null,
  hover: HoverState,
) {
  function update(event: PointerEvent) {
    const el = svg.value;
    const l = layout();
    if (!el || !l) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = (event.clientX - rect.left) * (l.width / rect.width);
    const t = timeAtX(svgX);
    if (t != null) hover.set(t, event.clientX, event.clientY);
  }

  return {
    onPointerMove: update,
    onPointerDown: update,
    onPointerLeave: () => hover.clear(),
    onPointerCancel: () => hover.clear(),
  };
}
