<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import DayStrip from "./components/DayStrip.vue";
import Legend from "./components/Legend.vue";
import LinkNotice from "./components/LinkNotice.vue";
import MapView from "./components/MapView.vue";
import MeteogramPanel from "./components/MeteogramPanel.vue";
import ModelPanel from "./components/ModelPanel.vue";
import Rail from "./components/Rail.vue";
import Toolbar from "./components/Toolbar.vue";
import { usePointForecast } from "./state/pointForecast";
import { useViewer } from "./state/store";

const viewer = useViewer();
const point = usePointForecast();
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
const frameReady = ref(false);
const rasterError = ref<string | null>(null);
const windError = ref<string | null>(null);
const pressureError = ref<string | null>(null);

/** Every failure that leaves the map standing, as one floating notice. */
const warnings = computed(() =>
  [
    viewer.state.sourceError ? `This model could not be loaded: ${viewer.state.sourceError}` : null,
    rasterError.value ? `Texture failed: ${rasterError.value}` : null,
    windError.value ? `Wind failed: ${windError.value}` : null,
    pressureError.value ? `Pressure failed: ${pressureError.value}` : null,
  ].filter((message): message is string => message !== null),
);

onMounted(viewer.load);
</script>

<template>
  <div class="app">
    <MapView
      v-if="viewer.state.catalogue"
      :config="viewer.state.catalogue.config"
      :bottom-inset="point.panelOpen.value ? panelHeight : 0"
      @frame-ready="frameReady = $event"
      @raster-error="rasterError = $event"
      @wind-error="windError = $event"
      @pressure-error="pressureError = $event"
    />
    <div v-if="viewer.state.status === 'error'" class="notice notice--error">{{ viewer.state.error }}</div>
    <div v-else-if="viewer.state.status === 'empty'" class="notice">Nothing is configured for this viewer yet.</div>
    <!-- The frame is up from the first paint, loading or not: every piece
         holds its final size, as a skeleton until its data lands, so the page
         fills in place rather than shifting as answers arrive. -->
    <template v-else>
      <Rail />
      <div v-if="warnings.length" class="notice notice--error notice--floating">
        <p v-for="message in warnings" :key="message">{{ message }}</p>
      </div>
      <!-- One row: the time control takes what is left of the width, and the
           corner column closes it on the right — the model picker, the
           toolbar and the legend, stacked right-aligned on the bar's baseline.
           On a narrow viewport the column moves above the row; `style.css`
           does that with `order`. -->
      <footer class="bottom">
        <LinkNotice />
        <DayStrip :frame-ready="frameReady" />
        <div class="corner">
          <ModelPanel />
          <Toolbar />
          <Legend />
        </div>
      </footer>
      <MeteogramPanel v-if="point.panelOpen.value" @height="panelHeight = $event" />
    </template>
  </div>
</template>
