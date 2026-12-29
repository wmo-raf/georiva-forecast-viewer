<script setup lang="ts">
/** Opens the comparison, beside the model picker: there only when another model draws the quantity on the map. */
import { Columns2 } from "lucide-vue-next";
import { useCompare } from "../state/compareStore";

const compare = useCompare();
</script>

<template>
  <button v-if="compare.available.value" type="button" class="compare-button" title="Compare models" @click="compare.enter()">
    <Columns2 :size="16" :stroke-width="1.75" aria-hidden="true" />
    Compare
  </button>
</template>
