<script setup lang="ts">
/**
 * The map toolbar, in the corner column between the model picker and the
 * legend: zoom in, zoom out, reset view, settings and full screen, in one row at its own
 * width, right-aligned: a fixed step per tool, up to the column's width.
 *
 * Settings is one dropup holding everything about how the map is shown
 * (`SettingsSections.vue`). A phone has the same sections in a sheet, and only
 * reset view and settings of these tools (`PhoneChrome.vue`).
 *
 * The panel closes from its button, its own close button, Escape or a press
 * anywhere outside the toolbar; changing a setting leaves it open so the map
 * can be watched as it changes. Closing with the close button or Escape hands
 * focus back to the cog; a press outside leaves it where the press put it. It
 * is held to the room above the toolbar and scrolls inside when it does not
 * fit, under a header — the title and the close button — pinned to its top. The cog carries no state of its own: the map shows what is
 * drawn.
 *
 * Reset view takes the map back to where it opened, the operator's opening
 * view (`map/openingView.ts`), and moves nothing but the camera.
 *
 * Full screen covers the whole page, chrome included, and is left out where
 * the browser has no Fullscreen API (Safari on iPhone) rather than shown as a
 * button that can never work.
 */
import { ChevronUp, Cog, House, Maximize, Minimize, Minus, Plus, X } from "lucide-vue-next";
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useZoom } from "../map/zoom";
import SettingsSections from "./SettingsSections.vue";

/** `down`: the toolbar is at the top of the page, and its panel opens below it. */
const props = defineProps<{ down?: boolean }>();

const zoom = useZoom();
const root = ref<HTMLElement | null>(null);
const cog = ref<HTMLButtonElement | null>(null);

// ---- the panel ----

const open = ref(false);
/** The room above the toolbar, so a tall panel scrolls rather than leaving the page. */
const maxHeight = ref<number | null>(null);

/** The gap the panel keeps from the toolbar below it and the page's top edge above it. */
const PANEL_MARGIN = 8 + 12;

function measureRoom() {
  if (!root.value) return;
  const { top, bottom } = root.value.getBoundingClientRect();
  maxHeight.value = Math.max(160, (props.down ? window.innerHeight - bottom : top) - PANEL_MARGIN);
}

/** Close from inside the panel — its close button or Escape — and hand focus back to the cog. */
function closeToCog() {
  if (!open.value) return;
  open.value = false;
  cog.value?.focus();
}

function closeOnOutsidePress(event: PointerEvent) {
  if (root.value && !root.value.contains(event.target as Node)) open.value = false;
}

watch(open, (isOpen) => {
  if (isOpen) {
    measureRoom();
    document.addEventListener("pointerdown", closeOnOutsidePress, true);
    window.addEventListener("resize", measureRoom);
  } else {
    document.removeEventListener("pointerdown", closeOnOutsidePress, true);
    window.removeEventListener("resize", measureRoom);
  }
});

// ---- full screen ----

const fullscreenSupported = typeof document !== "undefined" && !!document.fullscreenEnabled;
const fullscreen = ref(false);

function syncFullscreen() {
  fullscreen.value = document.fullscreenElement !== null;
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    // Refused by the browser (no user gesture, or a policy): nothing changes.
  }
}

onMounted(() => {
  if (fullscreenSupported) {
    document.addEventListener("fullscreenchange", syncFullscreen);
    syncFullscreen();
  }
});

onBeforeUnmount(() => {
  document.removeEventListener("fullscreenchange", syncFullscreen);
  document.removeEventListener("pointerdown", closeOnOutsidePress, true);
  window.removeEventListener("resize", measureRoom);
});
</script>

<template>
  <div ref="root" class="tools" :class="{ 'tools--down': down }" @keydown.escape="closeToCog">
    <div
      v-if="open"
      id="settings-panel"
      class="dropup settings"
      role="group"
      aria-label="Settings"
      :style="maxHeight ? { maxHeight: `${maxHeight}px` } : undefined"
    >
      <header class="settings__header">
        <span class="settings__title">Settings</span>
        <button type="button" class="settings__close" title="Close settings" aria-label="Close settings" @click="closeToCog">
          <X :size="14" :stroke-width="2" aria-hidden="true" />
        </button>
      </header>

      <SettingsSections />
    </div>

    <div class="tools__bar" role="toolbar" aria-label="Map tools">
      <button
        type="button"
        class="tools__button"
        title="Zoom in"
        aria-label="Zoom in"
        :disabled="!zoom.canZoomIn.value"
        @click="zoom.zoomIn()"
      >
        <Plus :size="16" :stroke-width="2" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="tools__button"
        title="Zoom out"
        aria-label="Zoom out"
        :disabled="!zoom.canZoomOut.value"
        @click="zoom.zoomOut()"
      >
        <Minus :size="16" :stroke-width="2" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="tools__button"
        title="Reset view"
        aria-label="Reset view"
        :disabled="!zoom.ready.value"
        @click="zoom.resetView()"
      >
        <House :size="16" :stroke-width="1.75" aria-hidden="true" />
      </button>
      <button
        ref="cog"
        type="button"
        class="tools__button tools__button--dropup"
        title="Settings"
        aria-label="Settings"
        :aria-expanded="open"
        aria-controls="settings-panel"
        @click="open = !open"
      >
        <Cog :size="16" :stroke-width="1.75" aria-hidden="true" />
        <ChevronUp
          class="tools__caret"
          :class="{ 'tools__caret--open': open }"
          :size="12"
          :stroke-width="2"
          aria-hidden="true"
        />
      </button>
      <button
        v-if="fullscreenSupported"
        type="button"
        class="tools__button"
        :title="fullscreen ? 'Exit full screen' : 'Full screen'"
        :aria-label="fullscreen ? 'Exit full screen' : 'Full screen'"
        @click="toggleFullscreen"
      >
        <component :is="fullscreen ? Minimize : Maximize" :size="16" :stroke-width="1.75" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
