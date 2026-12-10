<script setup lang="ts">
/**
 * What an address asked for that the viewer could not open as asked — a model
 * taken off, a run aged out, a time the run does not hold — said once, just
 * above the time bar (#958). It goes by itself after a few seconds, at the
 * visitor's first press or key, or from its own close button. The region is
 * always in the page, empty until there is something to say, so a screen
 * reader announces the notice as it arrives, politely.
 */
import { X } from "lucide-vue-next";
import { onBeforeUnmount, watch } from "vue";
import { useViewer } from "../state/store";

/** How long the notice stays when nobody touches the page. */
const SHOWN_FOR_MS = 8000;

const viewer = useViewer();

let timer: ReturnType<typeof setTimeout> | null = null;

function stopListening() {
  if (timer) clearTimeout(timer);
  timer = null;
  window.removeEventListener("pointerdown", dismiss, true);
  window.removeEventListener("keydown", dismiss, true);
}

function dismiss() {
  stopListening();
  viewer.dismissLinkNotice();
}

watch(
  () => viewer.linkNotice.value,
  (text) => {
    stopListening();
    if (!text) return;
    timer = setTimeout(dismiss, SHOWN_FOR_MS);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("keydown", dismiss, true);
  },
  { immediate: true },
);

onBeforeUnmount(stopListening);
</script>

<template>
  <div class="link-notice" role="status" aria-live="polite">
    <div v-if="viewer.linkNotice.value" class="notice link-notice__body">
      <p>{{ viewer.linkNotice.value }}</p>
      <button type="button" class="link-notice__close" aria-label="Dismiss" @click="dismiss">
        <X :size="14" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
