<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import CompareButton from "./components/CompareButton.vue";
import CompareView from "./components/CompareView.vue";
import DayStrip from "./components/DayStrip.vue";
import Legend from "./components/Legend.vue";
import LinkNotice from "./components/LinkNotice.vue";
import MapView from "./components/MapView.vue";
import MeteogramPanel from "./components/MeteogramPanel.vue";
import AreasKey from "./components/AreasKey.vue";
import ModelPanel from "./components/ModelPanel.vue";
import OverlaysControl from "./components/OverlaysControl.vue";
import PhoneChrome from "./components/PhoneChrome.vue";
import Rail from "./components/Rail.vue";
import Toolbar from "./components/Toolbar.vue";
import { useCompare } from "./state/compareStore";
import { usePointForecast } from "./state/pointForecast";
import { useViewer } from "./state/store";
import { useLayout } from "./ui/layout";

const viewer = useViewer();
const compare = useCompare();
const point = usePointForecast();
const { layout, phone } = useLayout();
/** The phone's time panel, so what the map and the notices put above it stands clear of it. */
const dockHeight = ref(0);
/** The areas' key above that panel, with its gap: the map's credit stands above both. */
const keyHeight = ref(0);
/** The meteogram panel's height while it is open, so the map can keep the pin above it. */
const panelHeight = ref(0);

// The point forecast is the Weather layer's: leaving Weather forgets it.
watch(viewer.weather, (inWeather) => {
  if (!inWeather) point.close();
});
// Another Weather model is asked for the same place.
watch(viewer.symbolsModel, (model, previous) => {
  if (model && previous && model !== previous) point.reload(model, viewer.symbolsBbox.value);
});
// The meteogram covers the day strip, play button and all: nothing plays under it.
watch(point.panelOpen, (open) => {
  if (open) viewer.setPlaying(false);
});
/** What the meteogram covers of the map: held sideways, a phone's covers all of it, and there is nothing to keep clear. */
const covered = computed(() => (point.panelOpen.value && layout.value !== "sideways" ? panelHeight.value : 0));
const frameReady = ref(false);
const rasterError = ref<string | null>(null);
const windError = ref<string | null>(null);
const pressureError = ref<string | null>(null);
const areasError = ref<string | null>(null);

/** Every failure that leaves the map standing, as one floating notice. */
const warnings = computed(() =>
  [
    viewer.state.sourceError ? `This model could not be loaded: ${viewer.state.sourceError}` : null,
    rasterError.value ? `Texture failed: ${rasterError.value}` : null,
    windError.value ? `Wind failed: ${windError.value}` : null,
    pressureError.value ? `Pressure failed: ${pressureError.value}` : null,
    areasError.value ? `Areas failed: ${areasError.value}` : null,
  ].filter((message): message is string => message !== null),
);

onMounted(viewer.load);
</script>

<template>
  <div
    class="app"
    :class="[`app--${layout}`, { 'app--phone': phone }]"
    :style="phone ? { '--fv-dock-h': `${dockHeight}px`, '--fv-key-h': `${keyHeight}px` } : undefined"
  >
    <!-- In place of the single view, which it hands its time and place back to. -->
    <CompareView v-if="compare.on.value" />
    <MapView
      v-else-if="viewer.state.catalogue"
      :config="viewer.state.catalogue.config"
      :bottom-inset="covered"
      @frame-ready="frameReady = $event"
      @raster-error="rasterError = $event"
      @wind-error="windError = $event"
      @pressure-error="pressureError = $event"
      @areas-error="areasError = $event"
    />
    <div v-if="viewer.state.status === 'error'" class="notice notice--error">{{ viewer.state.error }}</div>
    <div v-else-if="viewer.state.status === 'empty'" class="notice">Nothing is configured for this viewer yet.</div>
    <!-- The frame is up from the first paint, loading or not: every piece
         holds its final size, as a skeleton until its data lands, so the page
         fills in place rather than shifting as answers arrive. -->
    <template v-else-if="!compare.on.value">
      <PhoneChrome v-if="phone" :frame-ready="frameReady" :warnings="warnings" @height="dockHeight = $event" @key-height="keyHeight = $event" />
      <template v-else>
        <Rail />
        <OverlaysControl />
        <AreasKey />
        <div v-if="warnings.length" class="notice notice--error">
          <p v-for="message in warnings" :key="message">{{ message }}</p>
        </div>
        <!-- One row: the time control takes what is left of the width, and the
             corner column closes it on the right — the model picker, the
             toolbar and the legend, stacked right-aligned on the bar's baseline.
             A phone has a layout of its own (`ui/layout.ts`). -->
        <footer class="bottom">
          <LinkNotice />
          <DayStrip :frame-ready="frameReady" />
          <div class="corner">
            <div class="corner__models">
              <CompareButton />
              <ModelPanel />
            </div>
            <Toolbar />
            <Legend />
          </div>
        </footer>
      </template>
      <MeteogramPanel v-if="point.panelOpen.value" @height="panelHeight = $event" />
    </template>
  </div>
</template>
