<script setup lang="ts">
/**
 * Everything about how the map is shown, as the desktop's dropup and the
 * phone's sheet both hold it, in four sections, the quick switches first so
 * they are in view without scrolling and wind's sliders last. Rendered only
 * while open.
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
 */
import { computed } from "vue";
import { BASEMAPS } from "../map/basemap";
import { formatOffset, wallClock } from "../state/clock";
import { useViewer } from "../state/store";
import type { TimeMode } from "../state/timeSettings";
import { DENSITIES, RANGES, type Density } from "../state/windSettings";

const viewer = useViewer();

// ---- time ----

/** The visitor's zone as its offset now, so "Local" says what it means. */
const localOffset = computed(() => formatOffset(wallClock(new Date(), viewer.localZone).offset));

const timeModes = computed<{ value: TimeMode; label: string }[]>(() => [
  { value: "local", label: `Local (${localOffset.value})` },
  { value: "utc", label: "UTC" },
]);

// ---- pressure ----

const pressureUnavailable = computed(() => {
  if (viewer.state.comparing) return "Pressure isn't drawn when comparing models";
  if (viewer.weather.value) return "Pressure isn't drawn in Weather";
  return viewer.pressureOverlay.value === null ? "This model has no pressure overlay" : null;
});
const pressure = computed(() => viewer.state.pressure);

function setPressureSwitch(key: "isobars" | "highLow", event: Event) {
  viewer.setPressure({ [key]: (event.target as HTMLInputElement).checked });
}

// ---- wind ----

const windUnavailable = computed(() => {
  if (viewer.state.comparing) return "Wind isn't drawn when comparing models";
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
</script>

<template>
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
</template>
