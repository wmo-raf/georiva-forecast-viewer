<script setup lang="ts">
/**
 * The model's runs, newest first, as a row to swipe through under the models in
 * the phone's sheet: a run belongs to its model. The desktop's list is
 * `RunPicker.vue`'s. The row keeps its height while a model's runs are on
 * their way, so the models above it never move under a finger.
 */
import { computed, nextTick, ref, watch } from "vue";
import { runParts } from "../state/runs";
import { useViewer } from "../state/store";

const viewer = useViewer();

/** The one shown stands alone where there is nothing to choose, as in Weather. */
const runs = computed(() => {
  const choices = viewer.runChoices.value.map((r) => r.reference_time);
  if (choices.length) return choices;
  return viewer.selectedRun.value ? [viewer.selectedRun.value] : [];
});

function pick(referenceTime: string) {
  // Another run opens at now, so a step still moving would be thrown away.
  viewer.setPlaying(false);
  viewer.pickRun(referenceTime);
}

const row = ref<HTMLElement | null>(null);

// Another model's runs, or the sheet opening: the chosen one is in sight.
watch(
  runs,
  async () => {
    await nextTick();
    const chosen = row.value?.querySelector<HTMLElement>("[aria-checked=true]");
    if (row.value) row.value.scrollLeft = chosen ? chosen.offsetLeft - 20 : 0;
  },
  { immediate: true },
);
</script>

<template>
  <section class="runs">
    <h3 class="runs__heading">
      Run
      <span v-if="viewer.stale.value" class="phone__stale">Out of date</span>
    </h3>
    <div ref="row" class="runs__row" role="radiogroup" aria-label="Run">
      <button
        v-for="(run, i) in runs"
        :key="run"
        type="button"
        role="radio"
        class="runs__chip"
        :class="{ 'runs__chip--selected': run === viewer.selectedRun.value }"
        :aria-checked="run === viewer.selectedRun.value"
        @click="pick(run)"
      >
        <span class="runs__time">{{ runParts(run).time }}</span>
        <span class="runs__day">{{ i === 0 ? "Latest · " : "" }}{{ runParts(run).day }}</span>
      </button>
    </div>
  </section>
</template>
