<script setup lang="ts">
/**
 * What the areas on the map are, in a card of its own while they are on and
 * the panel that says so is closed: their name, what they cover, and each level
 * drawn, by its value alone. The names of the levels are in the panel, which
 * pressing the card opens. It says too when this run or step has no areas, as
 * nothing else would.
 *
 * The period is part of it: the raster beneath is often a total since the run
 * began, and an area is of its own window alone.
 *
 * Under the Overlays control on a desktop; just above the time panel on a phone.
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
  <button v-if="shown" type="button" class="areas-key" title="Open overlays" @click="sheet.toggle('overlays')">
    <span class="areas-key__what">
      <span class="areas-key__title">{{ viewer.areaSet.value?.name }}</span>
      {{ " " }}
      <span class="areas-key__period">{{ viewer.areasNote.value ?? viewer.areasPeriod.value }}</span>
    </span>
    <span v-if="levels.length" class="areas-key__levels">
      <span class="areas-key__measure">{{ levels[0].sign }}</span>
      <span v-for="level in levels" :key="level.level" class="areas-key__level">
        <span class="areas-swatch" :style="{ background: level.shade }" aria-hidden="true"></span>{{ level.level }}
      </span>
      <span v-if="levels[0].unit" class="areas-key__measure">{{ levels[0].unit }}</span>
    </span>
  </button>
</template>
