<script setup lang="ts">
/**
 * Overlays, top right on a desktop: what is drawn over the layer, in a panel
 * of its own under a pill that says how many are on. A phone has the same
 * sections in a sheet (`PhoneChrome.vue`).
 *
 * It stands only where the layer has an overlay to offer. The panel closes as
 * the settings' does (`Toolbar.vue`): its button, its close button, Escape, or
 * a press outside it.
 */
import { ChevronDown, Layers, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useViewer } from "../state/store";
import { useSheet } from "../ui/sheet";
import OverlaySections from "./OverlaySections.vue";

const viewer = useViewer();
const sheet = useSheet();
const root = ref<HTMLElement | null>(null);
const pill = ref<HTMLButtonElement | null>(null);
const open = computed(() => sheet.open.value === "overlays");

function closeToPill() {
  if (open.value && sheet.close()) pill.value?.focus();
}

function closeOnOutsidePress(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) sheet.close();
}

watch(
  () => open.value && !!viewer.areasOverlay.value,
  (listening) => {
    if (listening) document.addEventListener("pointerdown", closeOnOutsidePress, true);
    else {
      document.removeEventListener("pointerdown", closeOnOutsidePress, true);
      // The layer took the control away with it.
      if (open.value) sheet.close();
    }
  },
);

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", closeOnOutsidePress, true);
  if (open.value) sheet.close();
});
</script>

<template>
  <div v-if="viewer.areasOverlay.value" ref="root" class="overlays" @keydown.escape="closeToPill">
    <button
      ref="pill"
      type="button"
      class="overlays__pill"
      :aria-label="viewer.overlaysOn.value ? `Overlays, ${viewer.overlaysOn.value} on` : 'Overlays'"
      :aria-expanded="open"
      aria-controls="overlays-panel"
      @click="sheet.toggle('overlays')"
    >
      <Layers :size="16" :stroke-width="1.75" aria-hidden="true" />
      <span>Overlays</span>
      <span v-if="viewer.overlaysOn.value" class="overlays__badge">{{ viewer.overlaysOn.value }}</span>
      <ChevronDown class="tools__caret" :class="{ 'tools__caret--open': open }" :size="14" aria-hidden="true" />
    </button>
    <div v-if="open" id="overlays-panel" class="dropup" role="group" aria-label="Overlays">
      <header class="settings__header">
        <span class="settings__title">Overlays</span>
        <button type="button" class="settings__close" title="Close overlays" aria-label="Close overlays" @click="closeToPill">
          <X :size="14" :stroke-width="2" aria-hidden="true" />
        </button>
      </header>
      <OverlaySections />
    </div>
  </div>
</template>
