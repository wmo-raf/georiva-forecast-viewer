<script setup lang="ts">
/**
 * The layers a user can show, as the desktop's rail and the phone's button both
 * list them. The map draws the selected scalar quantity with wind and the
 * pressure overlay over it, so the list is scalar quantities only; wind and
 * pressure are the settings', which own their switches.
 *
 * Every quantity is listed, whichever model is on the map; one the current
 * model cannot draw names, under its label, the model picking it moves to.
 *
 * Above them, when any model can draw it, the Weather layer: Yr symbols over
 * the towns and nothing else (`state/weather.ts`). Always first, under the
 * operator's name for it, and set apart from the quantities by a rule — it is
 * a different kind of map, not another field.
 *
 * At the foot, how opaque the selected quantity is drawn. Not under its row,
 * which would move the rows as another is picked; not in Weather, which has no
 * raster to fade.
 */
import { computed } from "vue";
import { MIN_LAYER_OPACITY } from "../state/layerOpacity";
import { tagFor } from "../state/selection";
import { useViewer } from "../state/store";
import { isWeather } from "../state/weather";
import { layerIcon } from "../ui/icons";
import { useLayout } from "../ui/layout";
import OpacityFader from "./OpacityFader.vue";

const emit = defineEmits<{ picked: [] }>();

const viewer = useViewer();
const { phone } = useLayout();
const selected = computed(() => viewer.state.selection?.quantity ?? null);

/**
 * Under each quantity the current model cannot draw, the model picking it
 * moves to (`tagFor`); recomputed as the model changes.
 */
const tags = computed<Record<string, string | null>>(() => {
  const view = viewer.scalarView.value;
  const selection = viewer.state.selection;
  if (!view || !selection) return {};
  return Object.fromEntries(view.quantities.map((q) => [q.slug, tagFor(view, selection, q.slug)]));
});

function pick(slug: string) {
  viewer.pickQuantity(slug);
  emit("picked");
}
</script>

<template>
  <div v-if="!viewer.state.catalogue" class="rail__list" aria-hidden="true">
    <div v-for="n in 4" :key="n" class="rail__item rail__item--skel">
      <span class="skel skel--dot"></span>
      <span class="skel skel--line" :style="{ width: `${[96, 72, 110, 84][n - 1]}px` }"></span>
    </div>
  </div>
  <div v-else class="rail__list" role="radiogroup" aria-label="Layer">
    <template v-for="q in viewer.scalarQuantities.value" :key="q.slug">
      <button
        type="button"
        role="radio"
        :aria-checked="q.slug === selected"
        class="rail__item"
        :class="{ 'rail__item--selected': q.slug === selected }"
        @click="pick(q.slug)"
      >
        <component :is="layerIcon(q)" class="rail__icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
        <span class="rail__text">
          <span class="rail__label" :title="q.name">{{ q.name }}</span>
          <span v-if="tags[q.slug]" class="rail__tag" :title="`On ${tags[q.slug]}`">{{ phone ? `Opens on ${tags[q.slug]}` : tags[q.slug] }}</span>
        </span>
      </button>
      <hr v-if="isWeather(q.slug) && viewer.scalarQuantities.value.length > 1" class="rail__separator" />
    </template>
  </div>
  <template v-if="viewer.state.catalogue && viewer.quantity.value && !viewer.weather.value">
    <hr class="rail__separator" />
    <OpacityFader
      class="rail__fader"
      label="Opacity"
      :min="MIN_LAYER_OPACITY"
      :value="viewer.state.layerOpacity"
      @change="viewer.setLayerOpacity"
    />
  </template>
</template>
