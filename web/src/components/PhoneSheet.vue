<script setup lang="ts">
/**
 * A sheet of choices on a phone: from the bottom over the time panel, or at
 * the right when the phone is held sideways. The map beside it is neither
 * dimmed nor blocked, so a setting can be watched as it changes.
 *
 * It closes from its own button, Escape, or a tap on the map (`MapView.vue`).
 * It takes the focus as it opens and gives it back to whatever opened it.
 */
import { X } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref } from "vue";

defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();

const root = ref<HTMLElement | null>(null);
let opener: Element | null = null;

onMounted(() => {
  opener = document.activeElement;
  root.value?.focus({ preventScroll: true });
});

onBeforeUnmount(() => {
  // Only if the focus is still here: a tap elsewhere has already put it there.
  if (root.value?.contains(document.activeElement) && opener instanceof HTMLElement) {
    opener.focus({ preventScroll: true });
  }
});
</script>

<template>
  <section ref="root" class="sheet" role="dialog" :aria-label="title" tabindex="-1" @keydown.escape="emit('close')">
    <header class="sheet__head">
      <h2 class="sheet__title">{{ title }}</h2>
      <button type="button" class="sheet__close" aria-label="Close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </button>
    </header>
    <div class="sheet__body"><slot></slot></div>
  </section>
</template>
