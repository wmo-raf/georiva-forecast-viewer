import { ref, watch, type Ref } from "vue";

/**
 * Track an element's content width. Falls back to `fallback` until the first
 * real measurement, and where ResizeObserver does not exist (SSR, jsdom).
 */
export function useElementWidth(target: Ref<HTMLElement | null>, fallback = 900): Ref<number> {
  const width = ref(fallback);

  watch(
    target,
    (el, _old, onCleanup) => {
      if (!el) return;
      const initial = Math.round(el.getBoundingClientRect().width);
      if (initial > 0) width.value = initial;

      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect.width ?? 0);
        if (w > 0 && w !== width.value) width.value = w;
      });
      observer.observe(el);
      onCleanup(() => observer.disconnect());
    },
    { immediate: true, flush: "post" },
  );

  return width;
}
