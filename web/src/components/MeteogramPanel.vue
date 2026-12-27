<script setup lang="ts">
/**
 * The meteogram, along the whole bottom of the screen and over everything
 * there — the day strip and the corner column included — until it is closed.
 *
 * Its header names the place, and the model and run it is from: the Weather
 * source's, whose run is the one Forti serves. A click that finds no forecast
 * leaves the chart where it was and says so here. It reports its height, so
 * the map can keep the pin above it.
 */
import { MapPin, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { WEATHER_SYMBOLS_CREDIT } from "../map/basemap";
import { iconUrl } from "../map/weatherIcons";
import Meteogram from "../meteogram/Meteogram.vue";
import { placeLabel, usePointForecast } from "../state/pointForecast";
import { formatRun } from "../state/runs";
import { useViewer } from "../state/store";
import { useLayout } from "../ui/layout";

/** Room for a day's name over it, on a phone, where a long forecast would lose them all. */
const PHONE_DAY_WIDTH = 48;

const emit = defineEmits<{ height: [px: number] }>();

const viewer = useViewer();
const { layout, phone } = useLayout();
const point = usePointForecast();

/** The map's own icons, so the chart and the towns draw one set. */
const icons = (code: string) => iconUrl(code) ?? null;

/** Held sideways a phone is little taller than the chart, so its rows close up to fit both halves. */
const layoutOptions = computed(() => (layout.value === "sideways" ? { rowHeight: 16, gapHeight: 28 } : {}));

const shown = computed(() => point.state.shown);
const place = computed(() => (shown.value ? placeLabel(shown.value.pick) : ""));
const from = computed(() =>
  [viewer.source.value?.name, viewer.selectedRun.value ? formatRun(viewer.selectedRun.value) : null]
    .filter(Boolean)
    .join(" · "),
);

/** What the latest click came to, when it is not the chart below. */
const note = computed(() => {
  const { status, pin, problem, missed } = point.state;
  if (status === "loading" && pin) return { text: `Loading ${placeLabel(pin)}…`, error: false };
  if (problem === "outside" && missed) return { text: `No forecast at ${placeLabel(missed)}`, error: true };
  if (problem === "unavailable" && missed) {
    return { text: `Forecast unavailable for ${placeLabel(missed)}, try again shortly`, error: true };
  }
  return null;
});

const root = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

onMounted(() => {
  if (!root.value) return;
  observer = new ResizeObserver(([entry]) => emit("height", Math.round(entry.borderBoxSize[0]?.blockSize ?? 0)));
  observer.observe(root.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  emit("height", 0);
});
</script>

<template>
  <section v-if="shown" ref="root" class="meteo" aria-label="Meteogram">
    <header class="meteo__head">
      <MapPin class="meteo__pin" :size="16" aria-hidden="true" />
      <h2 class="meteo__place">{{ place }}</h2>
      <span class="meteo__from">{{ from }}</span>
      <span v-if="note" class="meteo__note" :class="{ 'meteo__note--error': note.error }" role="status">
        {{ note.text }}
      </span>
      <button type="button" class="meteo__close" aria-label="Close the meteogram" @click="point.close()">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>
    <Meteogram
      :forecast="shown.forecast"
      :icon-resolver="icons"
      :time-zone="viewer.zone.value"
      locale="en-GB"
      :location-name="place"
      :layout-options="layoutOptions"
      :min-day-width="phone ? PHONE_DAY_WIDTH : 0"
    />
    <!-- eslint-disable-next-line vue/no-v-html -- our own constant, the map's credit for the same icons -->
    <p class="meteo__credit" v-html="WEATHER_SYMBOLS_CREDIT"></p>
  </section>
</template>
