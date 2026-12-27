/**
 * Which of the three layouts the page is in, decided here and nowhere else:
 * the components ask it what to render, and `style.css` reads the classes
 * `App.vue` puts on the page from it, so the two can never disagree.
 *
 * - **desktop** — the rail, the corner column and the bottom bar.
 * - **upright** — a phone held upright, or any page as narrow: the choices
 *   along the top, everything about time in one panel along the bottom.
 * - **sideways** — a phone held sideways: the same, with the time and the
 *   days in one row and sheets at the right. Touch only, so a short desktop window
 *   keeps the desktop layout.
 */
import { computed, ref, type ComputedRef } from "vue";

export type Layout = "desktop" | "upright" | "sideways";

export const NARROW = "(max-width: 720px)";
export const SIDEWAYS = "(orientation: landscape) and (max-height: 500px) and (pointer: coarse)";

/** Sideways first: a small phone held sideways is narrow as well. */
export function layoutFor(narrow: boolean, sideways: boolean): Layout {
  if (sideways) return "sideways";
  return narrow ? "upright" : "desktop";
}

function create() {
  const queries = typeof window === "undefined" || !window.matchMedia ? [] : [NARROW, SIDEWAYS].map((q) => window.matchMedia(q));
  const read = () => layoutFor(queries[0]?.matches ?? false, queries[1]?.matches ?? false);
  const layout = ref<Layout>(read());
  // For the page's life, as the layout is.
  for (const query of queries) query.addEventListener("change", () => (layout.value = read()));
  return { layout, phone: computed(() => layout.value !== "desktop") };
}

let shared: { layout: Readonly<{ value: Layout }>; phone: ComputedRef<boolean> } | null = null;

export function useLayout() {
  shared ??= create();
  return shared;
}
