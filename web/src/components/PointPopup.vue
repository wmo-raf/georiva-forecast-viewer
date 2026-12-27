<script setup lang="ts">
/**
 * What a click on the Weather layer opens, while the meteogram is off: the
 * place, its forecast at the step on screen, and the switch that turns the
 * meteogram on. Rendered into the map's own popup (`MapView.vue`), which
 * places it over the pin.
 *
 * The step's numbers are the meteogram tooltip's rows (`stepSummary`), and
 * its time is the day strip's label, so the popup says each the way the
 * thing beside it does.
 */
import { computed } from "vue";
import { iconUrl } from "../map/weatherIcons";
import { stepLabel } from "../state/daystrip";
import { placeLabel, stepSummary, usePointForecast } from "../state/pointForecast";
import { useViewer } from "../state/store";
import { useLayout } from "../ui/layout";

const viewer = useViewer();
const { phone } = useLayout();
const point = usePointForecast();

const summary = computed(() => stepSummary(point.state.forecast, viewer.time.value));
const icon = computed(() => (summary.value?.symbolCode ? iconUrl(summary.value.symbolCode) : undefined));
const when = computed(() =>
  summary.value ? stepLabel(new Date(summary.value.t).toISOString(), viewer.zone.value) : "",
);
</script>

<template>
  <div v-if="point.state.pin" class="pointpop">
    <div class="pointpop__place">{{ placeLabel(point.state.pin) }}</div>

    <p v-if="point.state.status === 'loading'" class="pointpop__state" role="status">
      <span class="pointpop__spinner" aria-hidden="true"></span>
      Loading the forecast…
    </p>
    <p v-else-if="point.state.status === 'outside'" class="pointpop__state">No forecast here.</p>
    <p v-else-if="point.state.status === 'unavailable'" class="pointpop__state pointpop__state--error" role="alert">
      Forecast unavailable, try again shortly.
    </p>
    <template v-else-if="summary">
      <div class="pointpop__when">{{ when }}</div>
      <div class="pointpop__now">
        <img v-if="icon" class="pointpop__icon" :src="icon" alt="" width="44" height="44" />
        <dl class="pointpop__rows">
          <div v-for="row in summary.rows" :key="row.label" class="pointpop__row">
            <dt>{{ row.label }}</dt>
            <dd>{{ row.value }}</dd>
          </div>
        </dl>
      </div>
    </template>

    <!-- A plain button on a phone: a switch that is only ever off is a small target for one press. -->
    <button
      v-if="point.state.status !== 'outside' && phone"
      type="button"
      class="pointpop__open"
      :disabled="point.state.status !== 'ready'"
      @click="point.setOn(true)"
    >
      Show meteogram
    </button>
    <button
      v-else-if="point.state.status !== 'outside'"
      type="button"
      class="pointpop__switch"
      role="switch"
      aria-checked="false"
      :disabled="point.state.status !== 'ready'"
      @click="point.setOn(true)"
    >
      <span class="pointpop__track" aria-hidden="true"><span class="pointpop__thumb"></span></span>
      Show meteogram
    </button>
  </div>
</template>
