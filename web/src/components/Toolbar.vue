<script setup lang="ts">
/**
 * The map toolbar, in the corner column between the model picker and the
 * legend: zoom in, zoom out, reset view, settings and full screen, in one row at its own
 * width, right-aligned: a fixed step per tool, up to the column's width.
 *
 * Settings is one dropup holding everything about how the map is shown, in
 * four sections, the quick switches first so they are in view without
 * scrolling and wind's sliders last:
 *
 * - **Time** — valid times in the visitor's own zone or in UTC
 *   (`state/timeSettings.ts`). Runs keep their `00Z` names either way.
 * - **Map style** — Grey or Light, each with a swatch of its ground. The pick
 *   is kept for the kind of layer on screen: Weather opens on light and the
 *   rasters on grey until someone chooses otherwise.
 * - **Pressure** — isobars and highs and lows, two switches and nothing else:
 *   interval, colour and radius are the operator's or the map's.
 * - **Wind** — the switch and how the trails look. Wind is the toolbar's alone;
 *   the rail lists scalar quantities only.
 *
 * A section that cannot apply — a model with no wind or pressure binding, or
 * the Weather layer, which is symbols and nothing else — stays in the panel,
 * its controls disabled and the reason written under its heading. Its
 * settings are kept, and are drawn again once they can be.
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
import { BASEMAPS } from "../map/basemap";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useZoom } from "../map/zoom";
import { formatOffset, wallClock } from "../state/clock";
import { useViewer } from "../state/store";
import type { TimeMode } from "../state/timeSettings";
import { DENSITIES, RANGES, type Density } from "../state/windSettings";

const viewer = useViewer();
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
  if (root.value) maxHeight.value = Math.max(160, root.value.getBoundingClientRect().top - PANEL_MARGIN);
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

// ---- time ----

/** The visitor's zone as its offset now, so "Local" says what it means. */
const localOffset = computed(() => (open.value ? formatOffset(wallClock(new Date(), viewer.localZone).offset) : ""));

const timeModes = computed<{ value: TimeMode; label: string }[]>(() => [
  { value: "local", label: `Local (${localOffset.value})` },
  { value: "utc", label: "UTC" },
]);

// ---- pressure ----

const pressureUnavailable = computed(() => {
  if (viewer.weather.value) return "Pressure isn't drawn in Weather";
  return viewer.pressureOverlay.value === null ? "This model has no pressure overlay" : null;
});
const pressure = computed(() => viewer.state.pressure);

function setPressureSwitch(key: "isobars" | "highLow", event: Event) {
  viewer.setPressure({ [key]: (event.target as HTMLInputElement).checked });
}

// ---- wind ----

const windUnavailable = computed(() => {
  if (viewer.weather.value) return "Wind isn't drawn in Weather";
  return viewer.windBinding.value === null ? "This model has no wind data" : null;
});
const settings = computed(() => viewer.state.wind);

function setNumber(key: "speed" | "width" | "life", event: Event) {
  viewer.setWind({ [key]: Number((event.target as HTMLInputElement).value) });
}

function setDensity(density: Density) {
  viewer.setWind({ density });
}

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
  <div ref="root" class="tools" @keydown.escape="closeToCog">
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

      <section class="settings__section" aria-labelledby="settings-time">
        <h2 id="settings-time" class="settings__heading">Time</h2>
        <div class="wind__segments" role="radiogroup" aria-labelledby="settings-time">
          <button
            v-for="m in timeModes"
            :key="m.value"
            type="button"
            role="radio"
            class="wind__segment"
            :class="{ 'wind__segment--selected': viewer.state.timeMode === m.value }"
            :aria-checked="viewer.state.timeMode === m.value"
            @click="viewer.setTimeMode(m.value)"
          >
            {{ m.label }}
          </button>
        </div>
      </section>

      <section class="settings__section" aria-labelledby="settings-map">
        <h2 id="settings-map" class="settings__heading">Map style</h2>
        <div class="basemap__cards" role="radiogroup" aria-labelledby="settings-map">
          <button
            v-for="b in BASEMAPS"
            :key="b.name"
            type="button"
            role="radio"
            class="basemap__card"
            :class="{ 'basemap__card--selected': viewer.basemap.value === b.name }"
            :aria-checked="viewer.basemap.value === b.name"
            @click="viewer.setBasemap(b.name)"
          >
            <span
              class="basemap__swatch"
              :style="{ background: `linear-gradient(135deg, ${b.land} 50%, ${b.water} 50%)` }"
              aria-hidden="true"
            ></span>
            <span class="basemap__label">{{ b.label }}</span>
          </button>
        </div>
      </section>

      <section class="settings__section" aria-labelledby="settings-pressure">
        <h2 id="settings-pressure" class="settings__heading">Pressure</h2>
        <p v-if="pressureUnavailable" class="settings__note">{{ pressureUnavailable }}</p>
        <fieldset class="settings__body" :disabled="!!pressureUnavailable">
          <label class="dropup__switch-row dropup__switch-row--plain">
            <span>Isobars</span>
            <input
              type="checkbox"
              role="switch"
              class="switch"
              :checked="pressure.isobars"
              @change="setPressureSwitch('isobars', $event)"
            />
          </label>
          <label class="dropup__switch-row dropup__switch-row--plain">
            <span>Highs and lows</span>
            <input
              type="checkbox"
              role="switch"
              class="switch"
              :checked="pressure.highLow"
              @change="setPressureSwitch('highLow', $event)"
            />
          </label>
        </fieldset>
      </section>

      <section class="settings__section" aria-labelledby="settings-wind">
        <h2 id="settings-wind" class="settings__heading">Wind</h2>
        <p v-if="windUnavailable" class="settings__note">{{ windUnavailable }}</p>
        <fieldset class="settings__body" :disabled="!!windUnavailable">
          <label class="dropup__switch-row dropup__switch-row--plain">
            <span>Wind trails</span>
            <input
              type="checkbox"
              role="switch"
              class="switch"
              :checked="settings.on"
              @change="viewer.setWind({ on: ($event.target as HTMLInputElement).checked })"
            />
          </label>

          <fieldset class="wind__settings" :disabled="!settings.on">
            <label class="wind__field">
              <span class="wind__label">Speed</span>
              <input
                type="range"
                class="wind__slider"
                :min="RANGES.speed.min"
                :max="RANGES.speed.max"
                :step="RANGES.speed.step"
                :value="settings.speed"
                @input="setNumber('speed', $event)"
              />
              <span class="wind__ends" aria-hidden="true"><span>Slow</span><span>Fast</span></span>
            </label>

            <label class="wind__field">
              <span class="wind__label">
                Line width <span class="wind__value">{{ settings.width.toFixed(1) }} px</span>
              </span>
              <input
                type="range"
                class="wind__slider"
                :min="RANGES.width.min"
                :max="RANGES.width.max"
                :step="RANGES.width.step"
                :value="settings.width"
                @input="setNumber('width', $event)"
              />
            </label>

            <label class="wind__field">
              <span class="wind__label">Particle life</span>
              <input
                type="range"
                class="wind__slider"
                :min="RANGES.life.min"
                :max="RANGES.life.max"
                :step="RANGES.life.step"
                :value="settings.life"
                @input="setNumber('life', $event)"
              />
              <span class="wind__ends" aria-hidden="true"><span>Short</span><span>Long</span></span>
            </label>

            <div class="wind__field">
              <span id="wind-density" class="wind__label">Density</span>
              <div class="wind__segments" role="radiogroup" aria-labelledby="wind-density">
                <button
                  v-for="d in DENSITIES"
                  :key="d.value"
                  type="button"
                  role="radio"
                  class="wind__segment"
                  :class="{ 'wind__segment--selected': settings.density === d.value }"
                  :aria-checked="settings.density === d.value"
                  @click="setDensity(d.value)"
                >
                  {{ d.label }}
                </button>
              </div>
            </div>
          </fieldset>

          <button type="button" class="wind__reset" @click="viewer.resetWind()">Reset</button>
        </fieldset>
      </section>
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
