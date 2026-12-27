<script setup lang="ts">
/**
 * Everything over the map on a phone (`ui/layout.ts` says when it is one).
 *
 * What to look at is along the top — the layer, the model — with the settings
 * and reset view under it; when to look at is one panel along the bottom: the
 * legend, the step with the run beside it, and the days. The choices open in a
 * sheet, one at a time (`ui/sheet.ts`): a pick closes it, except in the
 * settings, where people try several.
 *
 * There is no zoom and no full screen: a phone is pinched, and Safari on
 * iPhone has no full screen to offer.
 *
 * It reports the panel's height, which changes with the legend, so the map's
 * credit and the notices can stand just above it.
 */
import { ChevronDown, Cog, House } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useZoom } from "../map/zoom";
import { formatRun } from "../state/runs";
import { useViewer } from "../state/store";
import { layerIcon } from "../ui/icons";
import { useLayout } from "../ui/layout";
import { useSheet, type SheetName } from "../ui/sheet";
import DayStrip from "./DayStrip.vue";
import LayerList from "./LayerList.vue";
import Legend from "./Legend.vue";
import LinkNotice from "./LinkNotice.vue";
import ModelList from "./ModelList.vue";
import PhoneSheet from "./PhoneSheet.vue";
import RunList from "./RunList.vue";
import SettingsSections from "./SettingsSections.vue";

defineProps<{ frameReady: boolean; warnings: string[] }>();
const emit = defineEmits<{ height: [px: number] }>();

const viewer = useViewer();
const zoom = useZoom();
const { layout } = useLayout();
const sheet = useSheet();

const TITLES: Record<SheetName, string> = { layer: "Layer", model: "Model", run: "Run", settings: "Settings" };

const quantity = computed(
  () => viewer.scalarQuantities.value.find((q) => q.slug === viewer.state.selection?.quantity) ?? null,
);
const model = computed(() => viewer.source.value);
const run = computed(() => viewer.selectedRun.value);
/** One run is named; several are a choice. */
const choosable = computed(() => viewer.runChoices.value.length > 1);

function openRuns() {
  // Picking a run resets the step, so a step still moving would be thrown away.
  viewer.setPlaying(false);
  sheet.toggle("run");
}

const dock = ref<HTMLElement | null>(null);
let observer: ResizeObserver | null = null;

onMounted(() => {
  if (!dock.value) return;
  observer = new ResizeObserver(([entry]) => emit("height", Math.round(entry.borderBoxSize[0]?.blockSize ?? 0)));
  observer.observe(dock.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  sheet.close();
});
</script>

<template>
  <div class="phone__top">
    <button
      type="button"
      class="phone__pill"
      :aria-expanded="sheet.open.value === 'layer'"
      aria-label="Choose layer"
      @click="sheet.toggle('layer')"
    >
      <template v-if="quantity">
        <component :is="layerIcon(quantity)" class="layers__icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
        <span class="layers__name">{{ quantity.name }}</span>
      </template>
      <span v-else class="skel skel--line layers__skel"></span>
      <ChevronDown class="layers__chevron" :size="16" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="phone__pill"
      :aria-expanded="sheet.open.value === 'model'"
      aria-label="Choose model"
      :disabled="!model"
      @click="sheet.toggle('model')"
    >
      <span v-if="model" class="layers__name">{{ model.name }}</span>
      <span v-else class="skel skel--line layers__skel"></span>
      <ChevronDown class="layers__chevron" :size="16" aria-hidden="true" />
    </button>
  </div>

  <div class="phone__tools" role="toolbar" aria-label="Map tools" aria-orientation="vertical">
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

  <div class="phone__notices">
    <div v-if="warnings.length" class="notice notice--error">
      <p v-for="message in warnings" :key="message">{{ message }}</p>
    </div>
    <LinkNotice />
  </div>

  <footer ref="dock" class="phone__dock">
    <Legend v-if="layout === 'upright'" />
    <DayStrip :frame-ready="frameReady">
      <template #run>
        <component
          :is="choosable ? 'button' : 'div'"
          v-if="run"
          class="phone__run"
          :type="choosable ? 'button' : undefined"
          :aria-expanded="choosable ? sheet.open.value === 'run' : undefined"
          @click="choosable && openRuns()"
        >
          <span class="phone__runtext">
            <span v-if="viewer.stale.value" class="phone__stale" role="status">Out of date</span>
            <span v-else class="phone__eyebrow">Run</span>
            <span class="phone__runname">{{ formatRun(run) }}</span>
          </span>
          <ChevronDown v-if="choosable" class="layers__chevron" :size="16" aria-hidden="true" />
        </component>
      </template>
      <template v-if="layout === 'sideways'" #legend><Legend /></template>
    </DayStrip>
  </footer>

  <PhoneSheet v-if="sheet.open.value" :key="sheet.open.value" :title="TITLES[sheet.open.value]" @close="sheet.close()">
    <LayerList v-if="sheet.open.value === 'layer'" @picked="sheet.close()" />
    <ModelList v-else-if="sheet.open.value === 'model'" @picked="sheet.close()" />
    <RunList v-else-if="sheet.open.value === 'run'" @picked="sheet.close()" />
    <SettingsSections v-else />
  </PhoneSheet>
</template>
