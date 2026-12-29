<script setup lang="ts">
/**
 * The strip above one compared map: its model and run, which open the menu
 * that changes either or makes it the reference, and the button taking it off.
 * Where the map can change places with another, the strip is what it is
 * dragged by; the same is in the menu, for a keyboard.
 *
 * With one start time for every map the run is chosen in the bar, not here.
 */
import { ChevronDown, GripVertical, X } from "lucide-vue-next";
import { computed } from "vue";
import { type Cell, useCompare } from "../state/compareStore";
import { formatRun } from "../state/runs";
import DropMenu from "./DropMenu.vue";

const props = defineProps<{ cell: Cell }>();
const emit = defineEmits<{ grab: [event: PointerEvent] }>();
const compare = useCompare();

const models = computed(() => compare.quantity.value?.sources ?? []);
const elsewhere = computed(() => new Set(compare.cells.value.filter((c) => c.key !== props.cell.key).map((c) => c.model)));
const movable = computed(() => compare.movable(props.cell.key));

/** A press on the open menu, or on the button taking the map off, is theirs. */
function grab(event: PointerEvent) {
  if (movable.value && !(event.target as Element).closest(".drop__panel, .cmp-strip__remove")) emit("grab", event);
}

const ownRuns = computed(() => (compare.sharedStart.value ? [] : props.cell.runs));
</script>

<template>
  <header class="cmp-strip" :class="{ 'cmp-strip--movable': movable }" @pointerdown="grab">
    <span v-if="movable" class="cmp-strip__grip" title="Drag to change places with another map">
      <GripVertical :size="14" aria-hidden="true" />
    </span>
    <DropMenu :label="`${cell.name}: change model or run`" button-class="cmp-strip__toggle">
      <template #button="{ open }">
        <span class="cmp-strip__name">{{ cell.name }}</span>
        <span v-if="cell.run" class="cmp-strip__run">{{ formatRun(cell.run.reference_time) }}</span>
        <ChevronDown class="model__chevron" :class="{ 'cmp-strip__chevron--open': open }" :size="14" aria-hidden="true" />
      </template>
      <template #default="{ close }">
        <button
          v-if="!cell.reference"
          type="button"
          class="model__option cmp-strip__reference"
          @click="
            compare.makeReference(cell.key);
            close();
          "
        >
          Measure differences from this model
        </button>
        <div class="model__heading">Model</div>
        <button
          v-for="s in models"
          :key="s.slug"
          type="button"
          class="model__option"
          :class="{ 'model__option--selected': s.slug === cell.model }"
          :aria-pressed="s.slug === cell.model"
          @click="
            compare.pickModel(cell.key, s.slug);
            close();
          "
        >
          <span class="model__name">{{ s.name }}</span>
          <span class="model__descriptor">{{ elsewhere.has(s.slug) ? "Change places" : s.descriptor }}</span>
        </button>
        <template v-if="ownRuns.length">
          <div class="model__heading">Run</div>
          <button
            v-for="(r, i) in ownRuns"
            :key="r.reference_time"
            type="button"
            class="model__option"
            :class="{ 'model__option--selected': r === cell.run }"
            :aria-pressed="r === cell.run"
            @click="
              compare.pickRun(cell.key, r.reference_time);
              close();
            "
          >
            <span>{{ formatRun(r.reference_time, { full: true }) }}</span>
            <span v-if="i === 0" class="runpick__tag">Latest</span>
          </button>
        </template>
      </template>
    </DropMenu>
    <span v-if="cell.reference" class="cmp-strip__tag" title="Differences are measured from this model">Ref<span class="cmp-strip__wide">erence</span></span>
    <button
      v-if="compare.canRemove.value"
      type="button"
      class="cmp-strip__remove"
      :aria-label="`Remove ${cell.name}`"
      :title="`Remove ${cell.name}`"
      @click="compare.removeModel(cell.key)"
    >
      <X :size="15" aria-hidden="true" />
    </button>
  </header>
</template>
