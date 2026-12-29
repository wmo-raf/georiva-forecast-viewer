<script setup lang="ts">
/**
 * A button and the panel it opens under itself, for the comparison's bar and
 * strips. It closes on Escape, on a press outside it, and when what it holds
 * calls `close`; Escape and `close` hand the focus back to the button. The
 * panel is held to the room below the button and scrolls past it.
 */
import { nextTick, onBeforeUnmount, ref, watch } from "vue";

withDefaults(defineProps<{ label: string; buttonClass?: string; align?: "left" | "right" }>(), {
  buttonClass: "",
  align: "left",
});

const root = ref<HTMLElement | null>(null);
const button = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const open = ref(false);
const maxHeight = ref(320);

const MARGIN = 14;

async function toggle() {
  open.value = !open.value;
  if (!open.value || !button.value) return;
  const { bottom } = button.value.getBoundingClientRect();
  maxHeight.value = Math.max(160, window.innerHeight - bottom - MARGIN);
  await nextTick();
  panel.value?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
}

function close() {
  open.value = false;
  button.value?.focus({ preventScroll: true });
}

function onEscape(event: KeyboardEvent) {
  if (!open.value) return;
  event.stopPropagation();
  close();
}

function closeOnOutsidePress(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false;
}

watch(open, (isOpen) => {
  if (isOpen) document.addEventListener("pointerdown", closeOnOutsidePress, true);
  else document.removeEventListener("pointerdown", closeOnOutsidePress, true);
});
onBeforeUnmount(() => document.removeEventListener("pointerdown", closeOnOutsidePress, true));
</script>

<template>
  <div ref="root" class="drop" :class="{ 'drop--open': open }" @keydown.escape="onEscape">
    <button ref="button" type="button" :class="buttonClass" :aria-expanded="open" :aria-label="label" :title="label" @click="toggle">
      <slot name="button" :open="open"></slot>
    </button>
    <div v-if="open" ref="panel" class="drop__panel" :class="`drop__panel--${align}`" role="group" :aria-label="label" :style="{ maxHeight: `${maxHeight}px` }">
      <slot :close="close"></slot>
    </div>
  </div>
</template>
