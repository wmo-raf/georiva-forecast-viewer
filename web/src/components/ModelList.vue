<script setup lang="ts">
/**
 * Every model, in the operator's order, as the desktop's panel and the phone's
 * sheet both list them. One that cannot draw the quantity on the map opens on
 * its own first (`selectSource`); the phone's list says which.
 */
import { computed } from "vue";
import { models, selectSource } from "../state/selection";
import { useViewer } from "../state/store";
import { useLayout } from "../ui/layout";

const emit = defineEmits<{ picked: [] }>();

const viewer = useViewer();
const { phone } = useLayout();

const sources = computed(() => (viewer.scalarView.value ? models(viewer.scalarView.value) : []));

/** By model, the quantity picking it would move the map to; null when it keeps the one on screen. */
const opensOn = computed<Record<string, string | null>>(() => {
  const view = viewer.scalarView.value;
  const selection = viewer.state.selection;
  if (!view || !selection) return {};
  return Object.fromEntries(
    sources.value.map(({ slug }) => {
      const { quantity } = selectSource(view, selection, slug);
      const moved = quantity !== selection.quantity;
      return [slug, moved ? (view.quantities.find((q) => q.slug === quantity)?.name ?? null) : null];
    }),
  );
});

function pick(slug: string) {
  viewer.pickSource(slug);
  emit("picked");
}
</script>

<template>
  <button
    v-for="s in sources"
    :key="s.slug"
    type="button"
    class="model__option"
    :aria-pressed="s.slug === viewer.state.selection?.source"
    :class="{ 'model__option--selected': s.slug === viewer.state.selection?.source }"
    @click="pick(s.slug)"
  >
    <span class="model__text">
      <span class="model__name">{{ s.name }}</span>
      <span v-if="phone && opensOn[s.slug]" class="rail__tag">Opens on {{ opensOn[s.slug] }}</span>
    </span>
    <span v-if="s.descriptor" class="model__descriptor">{{ s.descriptor }}</span>
  </button>
</template>
