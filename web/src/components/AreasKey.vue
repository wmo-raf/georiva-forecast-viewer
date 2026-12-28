<script setup lang="ts">
/**
 * What the outlines on the map are, by the legend, while areas are on and the
 * panel that says so is closed: their name, what they cover, and each level
 * drawn. It says too when this run or step has none, as nothing else would.
 *
 * The period is part of it: the raster beneath is often a total since the run
 * began, and an area is of its own window alone.
 */
import { computed } from "vue";
import { useViewer } from "../state/store";
import { useSheet } from "../ui/sheet";

const viewer = useViewer();
const sheet = useSheet();

const levels = computed(() => (viewer.areasUrl.value ? viewer.areaLevels.value.filter((level) => level.on) : []));
const shown = computed(
  () =>
    viewer.overlaysOn.value > 0 &&
    sheet.open.value !== "overlays" &&
    (levels.value.length > 0 || !!viewer.areasNote.value),
);
</script>

<template>
  <div v-if="shown" class="areas-key" role="group" aria-label="Areas on the map">
    <div class="areas-key__title">{{ viewer.areaSet.value?.name }}</div>
    <div v-if="viewer.areasNote.value" class="areas-key__period">{{ viewer.areasNote.value }}</div>
    <div v-else class="areas-key__period">{{ viewer.areasPeriod.value }}</div>
    <ul v-if="levels.length" class="areas-key__levels">
      <li v-for="level in levels" :key="level.level">
        <span class="areas-swatch" :style="{ background: level.shade }" aria-hidden="true"></span>{{ level.label }}
      </li>
    </ul>
  </div>
</template>
