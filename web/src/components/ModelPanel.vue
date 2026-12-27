<script setup lang="ts">
/**
 * "Select model", bottom right on a desktop: the models (`ModelList.vue`) under
 * a toggle. A phone has the same list in a sheet (`PhoneChrome.vue`).
 * The run lives in the bar, beside the timeline it governs — see `RunPicker`.
 */
import { ChevronUp } from "lucide-vue-next";
import { ref } from "vue";
import { useViewer } from "../state/store";
import ModelList from "./ModelList.vue";

const viewer = useViewer();
const open = ref(false);
</script>

<template>
  <div class="model" :class="{ 'model--open': open }" @keydown.escape="open = false">
    <button
      type="button"
      class="model__toggle"
      :aria-expanded="open"
      aria-controls="model-panel"
      :disabled="!viewer.source.value"
      @click="open = !open"
    >
      <span class="model__eyebrow">Select model</span>
      <span class="model__current">
        <span v-if="viewer.source.value" class="model__name">{{ viewer.source.value.name }}</span>
        <!-- Until the catalogue lands: the name's line, at a name's length. -->
        <span v-else class="skel skel--line model__skel" aria-label="Loading models"></span>
        <span v-if="viewer.source.value?.descriptor" class="model__descriptor">{{ viewer.source.value.descriptor }}</span>
        <ChevronUp class="model__chevron" :size="16" aria-hidden="true" />
      </span>
    </button>
    <div v-if="open" id="model-panel" class="model__panel">
      <div class="model__heading">Model</div>
      <ModelList @picked="open = false" />
    </div>
  </div>
</template>
