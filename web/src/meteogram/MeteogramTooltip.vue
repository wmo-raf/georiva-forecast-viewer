<script setup lang="ts">
import { computed } from "vue";
import type { TooltipRow } from "./tooltipRows";

const props = defineProps<{
  title: string;
  rows: TooltipRow[];
  clientX: number;
  clientY: number;
}>();

const OFFSET = 14;
const FLIP_MARGIN = 230;

/** Flip to the left of / above the pointer near the right and bottom viewport edges. */
const style = computed(() => {
  const vw = typeof window === "undefined" ? Infinity : window.innerWidth;
  const vh = typeof window === "undefined" ? Infinity : window.innerHeight;
  const flipX = props.clientX > vw - FLIP_MARGIN;
  const flipY = props.clientY > vh - 160;
  return {
    left: `${props.clientX + (flipX ? -OFFSET : OFFSET)}px`,
    top: `${props.clientY + (flipY ? -OFFSET : OFFSET)}px`,
    transform: `translate(${flipX ? "-100%" : "0"}, ${flipY ? "-100%" : "0"})`,
  };
});
</script>

<template>
  <div class="fg-tooltip" role="tooltip" :style="style">
    <div class="fg-tooltip__title">{{ title }}</div>
    <dl class="fg-tooltip__rows">
      <div v-for="row in rows" :key="row.label" class="fg-tooltip__row">
        <dt>{{ row.label }}</dt>
        <dd>{{ row.value }}</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.fg-tooltip {
  position: fixed;
  z-index: 50;
  pointer-events: none;
  background: var(--meteogram-tooltip-bg, #1a1a1a);
  color: var(--meteogram-tooltip-text, #fff);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.4;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
  min-width: 150px;
  font-family: var(--meteogram-font, inherit);
}

.fg-tooltip__title {
  font-weight: 600;
  margin-bottom: 4px;
  white-space: nowrap;
}

.fg-tooltip__rows {
  margin: 0;
}

.fg-tooltip__row {
  display: flex;
  justify-content: space-between;
  gap: 14px;
}

.fg-tooltip__row dt {
  opacity: 0.7;
}

.fg-tooltip__row dd {
  margin: 0;
  font-weight: 500;
  text-align: right;
  white-space: nowrap;
}
</style>
