<script setup lang="ts">
/**
 * The legend on a phone: standing on the map, its values beside the colours,
 * so the time panel is only about time. What it shows is `Legend.vue`'s, read
 * from the same layout of core's; only which way it runs is its own.
 *
 * It holds no slot: there is nothing beside it to move when it comes or goes.
 */
import { computed } from "vue";
import { useViewer } from "../state/store";
import { useLayout } from "../ui/layout";
import { legendBar, standing } from "../ui/legend";

const viewer = useViewer();
const { layout } = useLayout();

const unit = computed(() => viewer.shownParameter.value?.unit?.symbol ?? "");
const bar = computed(() => legendBar(viewer.shownParameter.value?.["x-georiva"].legend, "to top"));
/** The bar's height, in pixels: a phone held sideways has less to give. */
const height = computed(() => (layout.value === "sideways" ? 120 : 160));
const labels = computed(() => (bar.value ? standing(bar.value, height.value) : []));
</script>

<template>
  <div v-if="bar && !viewer.weather.value && viewer.layerDrawn.value" class="plegend" role="group" aria-label="Legend">
    <span v-if="unit" class="plegend__unit">{{ unit }}</span>
    <div class="plegend__scale" :style="{ height: `${height}px` }">
      <div class="plegend__bar">
        <span v-if="bar.over" class="plegend__arrow plegend__arrow--over" :style="{ background: bar.over }"></span>
        <div class="plegend__ramp" :style="{ background: bar.gradient }"></div>
        <span v-if="bar.under" class="plegend__arrow plegend__arrow--under" :style="{ background: bar.under }"></span>
      </div>
      <div class="plegend__labels">
        <!-- The widest label gives the column its width; the rest are placed over it. -->
        <span class="plegend__room" aria-hidden="true">
          <span v-for="tick in labels" :key="tick.index">{{ tick.text }}</span>
        </span>
        <span v-for="tick in labels" :key="tick.index" class="plegend__tick" :style="{ bottom: `${tick.at}%` }">
          {{ tick.text }}
        </span>
      </div>
    </div>
  </div>
</template>
