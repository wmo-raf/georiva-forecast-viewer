<script setup lang="ts">
/**
 * How far each compared model reaches, as a bar under the days on their own
 * axis: which models stand behind a time can be seen before going to it. A
 * model that ends before the others says when.
 */
import { computed } from "vue";
import { useCompare } from "../state/compareStore";
import { type DayCell, stepParts } from "../state/daystrip";
import { nowFractions } from "../state/now";
import { useViewer } from "../state/store";

const props = defineProps<{ cells: DayCell[] }>();
const viewer = useViewer();
const compare = useCompare();

const lanes = computed(() => {
  const times = compare.bar.times.value;
  const last = Date.parse(times[times.length - 1] ?? "");
  const place = (iso: string) => nowFractions(props.cells, new Date(iso), viewer.zone.value).now * 100;
  return compare.cells.value.map((cell) => {
    const steps = cell.time || cell.message ? (cell.run?.valid_times ?? []) : [];
    if (!steps.length) return { key: cell.key, name: cell.name, reference: cell.reference, from: 0, width: 0, ends: null };
    const end = steps[steps.length - 1];
    const from = place(steps[0]);
    const to = place(end);
    return {
      key: cell.key,
      name: cell.name,
      reference: cell.reference,
      from,
      width: Math.max(0, to - from),
      ends: Date.parse(end) < last ? { at: to, text: `ends ${stepParts(end, viewer.zone.value).when.replace(" ·", ",")}` } : null,
    };
  });
});
</script>

<template>
  <div v-for="lane in lanes" :key="lane.key" class="lane" :class="{ 'lane--reference': lane.reference }">
    <span class="lane__bar" :style="{ left: `${lane.from}%`, width: `${lane.width}%` }"></span>
    <!-- As wide as its bar at least, so what follows it clears both. -->
    <span class="lane__name" :style="{ marginLeft: `${Math.min(lane.from, 85)}cqw`, minWidth: `${lane.width}cqw` }">{{ lane.name }}</span>
    <span
      v-if="lane.ends"
      class="lane__end"
      :class="{ 'lane__end--inside': lane.ends.at > 80 }"
      :style="lane.ends.at > 80 ? { left: `${lane.ends.at}%` } : undefined"
    >
      {{ lane.ends.text }}
    </span>
  </div>
</template>
