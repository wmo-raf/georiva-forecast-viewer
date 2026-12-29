<script setup lang="ts">
/** Adds a model to the comparison: a button in the bar, or the grid's empty space (`tile`). */
import { Plus } from "lucide-vue-next";
import { useCompare } from "../state/compareStore";
import DropMenu from "./DropMenu.vue";

defineProps<{ tile?: boolean }>();
const compare = useCompare();
</script>

<template>
  <DropMenu
    v-if="compare.addable.value.length"
    label="Add model"
    :align="tile ? 'left' : 'right'"
    :button-class="tile ? 'cmp__tile' : 'cmp__pill'"
    :class="{ 'drop--tile': tile }"
  >
    <template #button><Plus :size="16" aria-hidden="true" />Add model</template>
    <template #default="{ close }">
      <button
        v-for="s in compare.addable.value"
        :key="s.slug"
        type="button"
        class="model__option"
        @click="
          compare.addModel(s.slug);
          close();
        "
      >
        <span class="model__name">{{ s.name }}</span>
        <span v-if="s.descriptor" class="model__descriptor">{{ s.descriptor }}</span>
      </button>
    </template>
  </DropMenu>
</template>
