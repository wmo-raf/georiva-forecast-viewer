<script setup lang="ts">
/**
 * What can be drawn over the layer, a section each, as the desktop's panel and
 * the phone's sheet both hold it. Areas is the first; another is a section
 * beside it, and a count in the store's `overlaysOn`.
 *
 * Areas the model on screen has none of stay listed, disabled, with the reason:
 * another model has them, and the switch is kept for it.
 *
 * Areas can stand without the layer they were made from: it is taken out from
 * under them here, and is back once they are off or another layer is picked.
 */
import { computed } from "vue";
import { setKey } from "../state/areas";
import { useViewer } from "../state/store";
import OpacityFader from "./OpacityFader.vue";

const viewer = useViewer();

const overlay = computed(() => viewer.areasOverlay.value);
const shown = computed(() => overlay.value?.on && !overlay.value.unavailable);
const sets = computed(() => viewer.areaSets.value.map((set) => ({ key: setKey(set), name: set.name })));
const chosen = computed(() => (viewer.areaSet.value ? setKey(viewer.areaSet.value) : ""));

const checked = (event: Event) => (event.target as HTMLInputElement).checked;
</script>

<template>
  <section v-if="overlay" class="settings__section" aria-label="Areas">
    <fieldset class="settings__body" :disabled="!!overlay.unavailable">
      <label class="dropup__switch-row dropup__switch-row--plain">
        <span>Areas</span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          :checked="overlay.on && !overlay.unavailable"
          @change="viewer.setAreasOn(checked($event))"
        />
      </label>
    </fieldset>
    <p v-if="overlay.unavailable" class="settings__note">{{ overlay.unavailable }}</p>
    <template v-else-if="shown">
      <select
        v-if="sets.length > 1"
        class="overlays__set"
        aria-label="Which areas"
        :value="chosen"
        @change="viewer.pickAreaSet(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="set in sets" :key="set.key" :value="set.key">{{ set.name }}</option>
      </select>
      <p v-else class="overlays__name">{{ sets[0]?.name }}</p>
      <p v-if="viewer.areasPeriod.value" class="overlays__period">{{ viewer.areasPeriod.value }}</p>
      <p v-if="viewer.areasNote.value" class="settings__note" role="status">{{ viewer.areasNote.value }}</p>
      <label v-for="level in viewer.areaLevels.value" :key="level.level" class="overlays__level">
        <input type="checkbox" :checked="level.on" @change="viewer.setAreaLevel(level.level, checked($event))" />
        <span class="areas-swatch" :style="{ background: level.shade }" aria-hidden="true"></span>
        <span>{{ level.label }}</span>
        <span class="overlays__count">{{ level.count }}</span>
      </label>
      <OpacityFader label="Fill" :value="viewer.state.areas.fill" @change="viewer.setAreasFill" />
      <label class="overlays__beneath">
        <input
          type="checkbox"
          :checked="viewer.state.layerBeneath"
          @change="viewer.setLayerBeneath(checked($event))"
        />
        <span>Show {{ viewer.quantity.value?.name }} beneath</span>
      </label>
    </template>
  </section>
</template>
