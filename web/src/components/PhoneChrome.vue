<script setup lang="ts">
/**
 * Everything over the map on a phone (`ui/layout.ts` says when it is one).
 *
 * What to look at is along the top: the layer, with the overlays, where the
 * layer has any, the settings and reset view in the other corner. When to look at is one card along the bottom, in
 * two rows: the step and the model it is from, then the days between the two
 * step buttons. The legend stands on the
 * map. One choice is open at a time (`ui/sheet.ts`). The layers are few and
 * drop from their own button, closing on a pick; the models, with their runs,
 * the overlays and the settings are longer, so they open in a sheet and stay open, as
 * people try several.
 *
 * There is no zoom and no full screen: a phone is pinched, and Safari on
 * iPhone has no full screen to offer.
 *
 * The areas' key, while there are areas, is a card of its own above the panel:
 * the panel is only about time. It reports the height of both, which change
 * with the way the phone is held, so the map's credit and the notices can stand
 * just above them.
 */
import { ChevronDown, Cog, House, Layers } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useZoom } from "../map/zoom";
import { runParts } from "../state/runs";
import { useViewer } from "../state/store";
import { layerIcon } from "../ui/icons";
import { useLayout } from "../ui/layout";
import { useSheet, type SheetName } from "../ui/sheet";
import AreasKey from "./AreasKey.vue";
import DayStrip from "./DayStrip.vue";
import LayerList from "./LayerList.vue";
import LinkNotice from "./LinkNotice.vue";
import ModelList from "./ModelList.vue";
import OverlaySections from "./OverlaySections.vue";
import PhoneLegend from "./PhoneLegend.vue";
import PhoneSheet from "./PhoneSheet.vue";
import RunChips from "./RunChips.vue";
import SettingsSections from "./SettingsSections.vue";

defineProps<{ frameReady: boolean; warnings: string[] }>();
const emit = defineEmits<{ height: [px: number]; keyHeight: [px: number] }>();

const viewer = useViewer();
const zoom = useZoom();
const { layout } = useLayout();
const sheet = useSheet();

const TITLES: Record<Exclude<SheetName, "layer">, string> = {
  model: "Model and run",
  overlays: "Overlays",
  settings: "Settings",
};

const quantity = computed(
  () => viewer.scalarQuantities.value.find((q) => q.slug === viewer.state.selection?.quantity) ?? null,
);
const model = computed(() => viewer.source.value);
const run = computed(() => (viewer.selectedRun.value ? runParts(viewer.selectedRun.value) : null));
const layersOpen = computed(() => sheet.open.value === "layer");
/** What is open as a sheet: everything but the layers, a list short enough to drop from its own button. */
const inSheet = computed(() => (sheet.open.value === "layer" ? null : sheet.open.value));
/** Held upright an open sheet covers the legend's foot, so the whole of it goes. */
const legendShown = computed(() => layout.value === "sideways" || !inSheet.value);

// A layer with nothing to put over it takes the button away, and its sheet with it.
watch(viewer.areasOverlay, (overlay) => {
  if (!overlay && sheet.open.value === "overlays") sheet.close();
});

const layerPill = ref<HTMLButtonElement | null>(null);

/** The focus goes back to the button, the list it was in being gone. */
function closeLayers() {
  if (sheet.close()) layerPill.value?.focus({ preventScroll: true });
}

const dock = ref<HTMLElement | null>(null);
const key = ref<HTMLElement | null>(null);
const KEY_GAP = 8;
let observer: ResizeObserver | null = null;

onMounted(() => {
  observer = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize } of entries) {
      const height = Math.round(borderBoxSize[0]?.blockSize ?? 0);
      if (target === dock.value) emit("height", height);
      else emit("keyHeight", height ? height + KEY_GAP : 0);
    }
  });
  if (dock.value) observer.observe(dock.value);
  if (key.value) observer.observe(key.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  sheet.close();
});
</script>

<template>
  <div class="phone__top">
    <div class="phone__layer" @keydown.escape="closeLayers">
      <button
        ref="layerPill"
        type="button"
        class="phone__pill"
        :aria-expanded="layersOpen"
        aria-controls="phone-layers"
        aria-label="Choose layer"
        @click="sheet.toggle('layer')"
      >
        <template v-if="quantity">
          <component :is="layerIcon(quantity)" class="layers__icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
          <span class="layers__name">{{ quantity.name }}</span>
        </template>
        <span v-else class="skel skel--line layers__skel"></span>
        <ChevronDown
          class="layers__chevron"
          :class="{ 'layers__chevron--open': layersOpen }"
          :size="16"
          aria-hidden="true"
        />
      </button>
      <Transition name="rail">
        <div v-if="layersOpen" id="phone-layers" class="phone__layers">
          <LayerList @picked="closeLayers" />
        </div>
      </Transition>
    </div>
  </div>

  <div class="phone__tools" role="toolbar" aria-label="Map tools" aria-orientation="vertical">
    <button
      v-if="viewer.areasOverlay.value"
      type="button"
      class="phone__tool"
      :aria-label="viewer.overlaysOn.value ? `Overlays, ${viewer.overlaysOn.value} on` : 'Overlays'"
      :aria-expanded="sheet.open.value === 'overlays'"
      @click="sheet.toggle('overlays')"
    >
      <Layers :size="20" :stroke-width="1.75" aria-hidden="true" />
      <span v-if="viewer.overlaysOn.value" class="overlays__badge" aria-hidden="true">{{ viewer.overlaysOn.value }}</span>
    </button>
    <button
      type="button"
      class="phone__tool"
      aria-label="Settings"
      :aria-expanded="sheet.open.value === 'settings'"
      @click="sheet.toggle('settings')"
    >
      <Cog :size="20" :stroke-width="1.75" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="phone__tool"
      aria-label="Reset view"
      :disabled="!zoom.ready.value"
      @click="zoom.resetView()"
    >
      <House :size="20" :stroke-width="1.75" aria-hidden="true" />
    </button>
  </div>

  <!-- One column, so a notice stands on the legend and never over it; beside it,
       held sideways. -->
  <div class="phone__notices" :class="{ 'phone__notices--under-list': layersOpen }">
    <div v-if="warnings.length" class="notice notice--error">
      <p v-for="message in warnings" :key="message">{{ message }}</p>
    </div>
    <LinkNotice />
    <PhoneLegend v-if="legendShown" />
    <div ref="key" class="phone__key"><AreasKey v-if="legendShown" /></div>
  </div>

  <footer ref="dock" class="phone__dock">
    <!-- What the step beside it is of: whose forecast, and from when. -->
    <button
      type="button"
      class="phone__source"
      :aria-expanded="inSheet === 'model'"
      aria-label="Choose model and run"
      :disabled="!model"
      @click="sheet.toggle('model')"
    >
      <span v-if="model" class="phone__model">
        <span class="phone__modelname">{{ model.name }}</span>
        <span v-if="viewer.stale.value" class="phone__stale" role="status">Out of date</span>
        <span v-else-if="run" class="phone__run">Run {{ run.date }} {{ run.time }}</span>
      </span>
      <span v-else class="phone__model"><span class="skel skel--line layers__skel"></span></span>
      <ChevronDown class="layers__chevron" :size="16" aria-hidden="true" />
    </button>
    <DayStrip :frame-ready="frameReady" />
  </footer>

  <PhoneSheet v-if="inSheet" :key="inSheet" :title="TITLES[inSheet]" @close="sheet.close()">
    <template v-if="inSheet === 'model'">
      <ModelList />
      <RunChips />
    </template>
    <OverlaySections v-else-if="inSheet === 'overlays'" />
    <SettingsSections v-else />
  </PhoneSheet>
</template>
