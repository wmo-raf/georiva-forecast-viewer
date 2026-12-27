<script setup lang="ts">
/**
 * The left rail, on a desktop: the layers (`LayerList.vue`) under a pill. A
 * phone has the same list, with rows a finger's height (`PhoneChrome.vue`).
 *
 * It collapses behind a pill that names the quantity on the map. The pill is
 * the only thing that opens or closes it: picking a quantity, Escape and the
 * map all leave it as it is. It starts open, and is never stored.
 *
 * Until the catalogue lands the pill and the list are skeletons: the frame is
 * up from the first paint, and they fill in where they stand.
 */
import { ChevronDown } from "lucide-vue-next";
import { computed, ref } from "vue";
import { useViewer } from "../state/store";
import { layerIcon } from "../ui/icons";
import LayerList from "./LayerList.vue";

const viewer = useViewer();
const selected = computed(() => viewer.state.selection?.quantity ?? null);
const selectedQuantity = computed(() => viewer.scalarQuantities.value.find((q) => q.slug === selected.value) ?? null);

const open = ref(true);
</script>

<template>
  <div class="layers">
    <button
      type="button"
      class="layers__pill"
      :aria-expanded="open"
      aria-controls="layers-menu"
      :title="open ? 'Hide layers' : 'Show layers'"
      @click="open = !open"
    >
      <template v-if="selectedQuantity">
        <component
          :is="layerIcon(selectedQuantity)"
          class="layers__icon"
          :size="16"
          :stroke-width="1.75"
          aria-hidden="true"
        />
        <span class="layers__name">{{ selectedQuantity.name }}</span>
      </template>
      <span v-else class="skel skel--line layers__skel" aria-label="Loading layers"></span>
      <ChevronDown
        class="layers__chevron"
        :class="{ 'layers__chevron--open': open }"
        :size="16"
        :stroke-width="2"
        aria-hidden="true"
      />
    </button>
    <Transition name="rail">
      <aside v-show="open" id="layers-menu" class="rail">
        <LayerList />
      </aside>
    </Transition>
  </div>
</template>
