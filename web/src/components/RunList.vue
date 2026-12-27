<script setup lang="ts">
/** The runs there are to choose from, newest first, for the phone's sheet. The desktop's list is `RunPicker.vue`'s. */
import { formatRun } from "../state/runs";
import { useViewer } from "../state/store";

const emit = defineEmits<{ picked: [] }>();

const viewer = useViewer();

function pick(referenceTime: string) {
  viewer.pickRun(referenceTime);
  emit("picked");
}
</script>

<template>
  <div role="radiogroup" aria-label="Run">
    <button
      v-for="(r, i) in viewer.runChoices.value"
      :key="r.reference_time"
      type="button"
      role="radio"
      class="rail__item"
      :class="{ 'rail__item--selected': r.reference_time === viewer.selectedRun.value }"
      :aria-checked="r.reference_time === viewer.selectedRun.value"
      @click="pick(r.reference_time)"
    >
      <span class="rail__text">
        <span class="rail__label">{{ formatRun(r.reference_time, { full: true }) }}</span>
        <span v-if="i === 0" class="rail__tag">Latest</span>
      </span>
    </button>
  </div>
</template>
