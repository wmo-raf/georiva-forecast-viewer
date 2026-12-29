<script setup lang="ts">
/**
 * Comparison mode's frame (`docs/comparison-mode.md`): one bar along the top
 * for what every map shares, the maps, each under its own strip, and one time
 * bar along the bottom. Nothing floats over a map but what belongs to it.
 *
 * The maps are one list whatever the layout, which only places them, so they
 * keep their view, their time and the marked place when it changes.
 */
import { ChevronDown, Columns3, LayoutGrid, PanelRight, X } from "lucide-vue-next";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Together } from "../map/together";
import { attachMap, keepView } from "../map/zoom";
import type { CompareLayout } from "../state/compare";
import { useCompare } from "../state/compareStore";
import { MIN_LAYER_OPACITY } from "../state/layerOpacity";
import { formatRun } from "../state/runs";
import { useViewer } from "../state/store";
import { type Slot, slotAt, useDragSwap } from "../ui/dragSwap";
import { layerIcon } from "../ui/icons";
import AddModel from "./AddModel.vue";
import CompareLanes from "./CompareLanes.vue";
import CompareMap from "./CompareMap.vue";
import CompareStrip from "./CompareStrip.vue";
import DayStrip from "./DayStrip.vue";
import DropMenu from "./DropMenu.vue";
import Legend from "./Legend.vue";
import LinkNotice from "./LinkNotice.vue";
import OpacityFader from "./OpacityFader.vue";
import Toolbar from "./Toolbar.vue";

const viewer = useViewer();
const compare = useCompare();
const together = new Together();

const LAYOUTS: Record<CompareLayout, { name: string; icon: typeof X }> = {
  grid: { name: "Grid", icon: LayoutGrid },
  columns: { name: "Columns", icon: Columns3 },
  lead: { name: "Lead map", icon: PanelRight },
};

const config = computed(() => viewer.state.catalogue!.config);
const count = computed(() => compare.cells.value.length);
/** Three maps in a grid of four leave a space. */
const space = computed(() => compare.layout.value === "grid" && count.value === 3);

// ---- carrying a map to another's place ----

const root = ref<HTMLElement | null>(null);
const mapEls = () => [...(root.value?.querySelectorAll<HTMLElement>("[data-map]") ?? [])];

/** Each map's place as the layout has it, read when one is picked up. */
let slots: Slot[] = [];

function readSlots() {
  const page = root.value?.getBoundingClientRect();
  slots = mapEls().map((el) => ({
    key: Number(el.dataset.map),
    x: el.offsetLeft + (page?.left ?? 0),
    y: el.offsetTop + (page?.top ?? 0),
    width: el.offsetWidth,
    height: el.offsetHeight,
  }));
}

/** The place under a point where the one held may be put down: another map's that can change places. */
function placeAt(x: number, y: number, key: number): number | null {
  const slot = slotAt(slots, x, y);
  return slot && slot.key !== key && compare.movable(slot.key) ? slot.key : null;
}

const drag = useDragSwap(placeAt, compare.swapMaps);
const { held, over, by } = drag;
const slotOf = (key: number | null) => slots.find((s) => s.key === key);

/** The map held follows the pointer, and the one it is over has moved into its place. */
function carried(key: number) {
  if (held.value === null) return undefined;
  if (key === held.value) return { translate: `${by.value.x}px ${by.value.y}px` };
  const from = slotOf(held.value);
  const to = slotOf(key);
  return key === over.value && from && to ? { translate: `${from.x - to.x}px ${from.y - to.y}px` } : undefined;
}

/** The empty place: where the map held came from, or the one made for it. */
const hole = computed(() => {
  const slot = held.value === null ? undefined : slotOf(over.value ?? held.value);
  return slot ? { left: `${slot.x}px`, top: `${slot.y}px`, width: `${slot.width}px`, height: `${slot.height}px` } : null;
});

const GLIDE_MS = 200;
/** The map just let go, over the others until it is down. */
const landing = ref<number | null>(null);

/** Where each map appears, by its centre: a tilt leaves that where it is. */
type Centres = Map<HTMLElement, { x: number; y: number }>;
const centres = (): Centres =>
  new Map(
    mapEls().map((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return [el, { x: left + width / 2, y: top + height / 2 }];
    }),
  );

/** Every map glides from where it was let go to where it now belongs, whether the two changed places or not. */
function land(key: number, before: Centres) {
  setTimeout(() => {
    if (landing.value === key) landing.value = null;
  }, GLIDE_MS);
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const after = centres();
  for (const [el, from] of before) {
    const to = after.get(el);
    if (!to) continue;
    const [x, y] = [from.x - to.x, from.y - to.y];
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue;
    const lifted = Number(el.dataset.map) === key;
    el.animate(
      [
        { translate: `${x}px ${y}px`, ...(lifted ? { rotate: "1deg", scale: "1.01", opacity: 0.9 } : {}) },
        { translate: "0 0", ...(lifted ? { rotate: "0deg", scale: "1", opacity: 1 } : {}) },
      ],
      { duration: GLIDE_MS, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
    );
  }
}

/** Where the maps were let go, until the page is drawn without the drag. */
let letGo: Centres | null = null;

// At once: the places are read before anything moves, and where the maps were let go before the page is drawn again.
watch(
  held,
  (now, before) => {
    if (now !== null) {
      for (const el of mapEls()) for (const glide of el.getAnimations?.() ?? []) glide.cancel();
      readSlots();
    } else {
      letGo = centres();
      landing.value = before;
    }
  },
  { flush: "sync" },
);
watch(
  held,
  (now, before) => {
    if (now === null && before !== null && letGo) land(before, letGo);
    letGo = null;
  },
  { flush: "post" },
);

function onKey(event: KeyboardEvent) {
  if (event.key === "Escape") compare.point.value = null;
}

onMounted(() => {
  window.addEventListener("keydown", onKey);
  // The places read at the start no longer hold.
  window.addEventListener("resize", drag.cancel);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("resize", drag.cancel);
  drag.cancel();
  keepView(together.view);
  attachMap(null);
});
</script>

<template>
  <div ref="root" class="cmp" :class="{ 'cmp--dragging': held !== null }">
    <div class="cmp__bar">
      <DropMenu label="Quantity" button-class="cmp__pill">
        <template #button="{ open }">
          <template v-if="compare.quantity.value">
            <component :is="layerIcon(compare.quantity.value)" class="rail__icon" :size="16" :stroke-width="1.75" aria-hidden="true" />
            {{ compare.quantity.value.name }}
          </template>
          <ChevronDown class="layers__chevron" :class="{ 'layers__chevron--open': open }" :size="15" aria-hidden="true" />
        </template>
        <template #default="{ close }">
          <button
            v-for="{ quantity, enabled } in compare.choices.value"
            :key="quantity.slug"
            type="button"
            class="rail__item"
            :class="{ 'rail__item--selected': quantity.slug === compare.quantity.value?.slug }"
            :aria-pressed="quantity.slug === compare.quantity.value?.slug"
            :disabled="!enabled"
            :title="enabled ? undefined : 'Fewer than two of these models have it'"
            @click="
              compare.pickQuantity(quantity.slug);
              close();
            "
          >
            <component :is="layerIcon(quantity)" class="rail__icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
            <span class="rail__label">{{ quantity.name }}</span>
          </button>
          <hr class="rail__separator" />
          <OpacityFader
            class="rail__fader"
            label="Opacity"
            :min="MIN_LAYER_OPACITY"
            :value="viewer.state.layerOpacity"
            @change="viewer.setLayerOpacity"
          />
        </template>
      </DropMenu>

      <div class="cmp__layouts" role="group" aria-label="Layout">
        <button
          v-for="name in compare.layouts.value"
          :key="name"
          type="button"
          class="cmp__layout"
          :class="{ 'cmp__layout--selected': name === compare.layout.value }"
          :aria-pressed="name === compare.layout.value"
          :aria-label="LAYOUTS[name].name"
          :title="LAYOUTS[name].name"
          @click="compare.setLayout(name)"
        >
          <component :is="LAYOUTS[name].icon" :size="15" :stroke-width="1.75" aria-hidden="true" />
          <span class="cmp__wide">{{ LAYOUTS[name].name }}</span>
        </button>
      </div>

      <DropMenu v-if="compare.sharedStart.value" label="Run for every map" button-class="cmp__pill">
        <template #button="{ open }">
          <span class="cmp__quiet">Run</span>{{ formatRun(compare.sharedStart.value) }}
          <ChevronDown class="layers__chevron" :class="{ 'layers__chevron--open': open }" :size="15" aria-hidden="true" />
        </template>
        <template #default="{ close }">
          <p class="cmp__hint">Totals add up from the start of a run, so every map uses one start time.</p>
          <button
            v-for="(start, i) in compare.sharedStarts.value"
            :key="start"
            type="button"
            class="model__option"
            :class="{ 'model__option--selected': start === compare.sharedStart.value }"
            :aria-pressed="start === compare.sharedStart.value"
            @click="
              compare.pickSharedRun(start);
              close();
            "
          >
            <span>{{ formatRun(start, { full: true }) }}</span>
            <span v-if="i === 0" class="runpick__tag">Latest</span>
          </button>
        </template>
      </DropMenu>

      <Legend class="cmp__legend" :parameter="compare.scale.value" />
      <Toolbar down />
      <span class="cmp__quiet cmp__wide">{{ count }} models</span>
      <AddModel />
      <button type="button" class="cmp__pill" title="Back to one map" @click="compare.exit()">
        <X :size="15" aria-hidden="true" />Exit
      </button>
    </div>

    <p v-if="compare.warning.value" class="cmp__warning" role="status">{{ compare.warning.value }}</p>

    <div v-if="hole" class="cmp__hole" aria-hidden="true" :style="hole"></div>
    <div class="cmp__maps" :class="`cmp__maps--${compare.layout.value}`" :style="{ '--fv-beside': count - 1 }">
      <section v-for="cell in compare.cells.value" :key="cell.key" class="cmp__cell" :class="{ 'cmp__cell--held': cell.key === held, 'cmp__cell--landing': cell.key === landing }" :style="carried(cell.key)" :data-map="cell.key" :aria-label="cell.name">
        <CompareStrip :cell="cell" @grab="drag.start(cell.key, $event)" />
        <CompareMap :cell="cell" :config="config" :together="together" />
      </section>
      <AddModel v-if="space && compare.addable.value.length" tile />
      <p v-else-if="space" class="cmp__space">No other model has {{ compare.quantity.value?.name }}</p>
    </div>

    <footer class="cmp__foot">
      <LinkNotice />
      <DayStrip :frame-ready="compare.ready.value" :bar="compare.bar">
        <template #lanes="{ cells }"><CompareLanes :cells="cells" /></template>
      </DayStrip>
    </footer>
  </div>
</template>
