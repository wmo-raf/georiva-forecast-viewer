<script setup lang="ts">
/**
 * A point forecast as Yr draws one: temperature with its weather symbols and
 * precipitation bars above, wind speed, gusts and direction below. Width
 * follows the container down to `minWidth`, or to `minDayWidth` for each day,
 * then the chart scrolls sideways under its left-hand scales, which stay where they are.
 *
 * Icons come from the caller (`iconResolver`), never from here: the viewer has
 * one icon set, the map's, and this chart draws the same one.
 */
import { computed, ref, useId } from "vue";
import type { ForecastJSON, IconResolver } from "./types";
import { nearestPointIndex, normalizeForecast } from "./normalize";
import { LABELS } from "./labels";
import { HOUR_MS, formatTooltipTime } from "./timeAxis";
import { meteogramRows } from "./tooltipRows";
import { DEFAULT_METEOGRAM_OPTIONS, useMeteogramLayout, type MeteogramLayoutOptions } from "./useMeteogramLayout";
import { useElementWidth } from "./useElementWidth";
import { createHoverState } from "./hover";
import { useChartPointer } from "./useChartPointer";
import MeteogramTooltip from "./MeteogramTooltip.vue";

const props = withDefaults(
  defineProps<{
    /** A met.no / Forti ForecastJSON payload. */
    forecast: ForecastJSON | null;
    /** Map a symbol_code to an image URL; a code it answers null for is drawn as a dot. */
    iconResolver: IconResolver;
    /** Only draw this many hours from the first point. */
    hours?: number;
    /** Fixed chart width in px. Omit to follow the container width. */
    width?: number;
    /** Below this container width the chart stops shrinking and scrolls. */
    minWidth?: number;
    /** The same, for each day of the forecast: a long one scrolls rather than squeeze its days. */
    minDayWidth?: number;
    /** IANA zone day boundaries, hour labels and the tooltip are read in. */
    timeZone?: string;
    /** BCP 47 locale for day, hour and number formatting. */
    locale?: string;
    /** Used in the SVG's accessible name. */
    locationName?: string;
    /** Escape hatch for the pixel layout (heights, gutters, icon size...). */
    layoutOptions?: Partial<MeteogramLayoutOptions>;
  }>(),
  { minWidth: 560, minDayWidth: 0, timeZone: "UTC", locale: "en" },
);

const root = ref<HTMLElement | null>(null);
const svgRoot = ref<SVGSVGElement | null>(null);
const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
const arrowId = `${uid}-arrow`;

const measured = useElementWidth(root);

/** How far the chart is scrolled; past zero its own left-hand scales have gone, and the held copy stands in. */
const scrolled = ref(0);

const labels = LABELS;

const points = computed(() => normalizeForecast(props.forecast, { hours: props.hours }));

/** The narrowest the days may be drawn, with the scales either side of them. */
const daysWidth = computed(() => {
  const [first, last] = [points.value[0], points.value.at(-1)];
  if (!first || !last || !props.minDayWidth) return 0;
  const { axisGutter, axisGutterRight } = { ...DEFAULT_METEOGRAM_OPTIONS, ...props.layoutOptions };
  return Math.ceil(((last.t - first.t) / (24 * HOUR_MS)) * props.minDayWidth + axisGutter + axisGutterRight);
});

const chartWidth = computed(() => Math.max(props.width ?? measured.value, props.minWidth, daysWidth.value));

/** The forecast's own point, which sunrise and sunset are reckoned for: GeoJSON's [lon, lat]. */
const location = computed(() => {
  const [lon, lat] = props.forecast?.geometry?.coordinates ?? [];
  return typeof lon === "number" && typeof lat === "number" ? { lat, lon } : null;
});

const { layout, indexAtX } = useMeteogramLayout(points, () => ({
  location: location.value,
  ...props.layoutOptions,
  width: chartWidth.value,
  timeZone: props.timeZone,
  locale: props.locale,
}));

const symbols = computed(() =>
  (layout.value?.symbolTicks ?? []).map((tick) => ({ ...tick, url: props.iconResolver(tick.symbolCode) })),
);

const hover = createHoverState();
const pointer = useChartPointer(
  svgRoot,
  () => layout.value,
  (x) => {
    const i = indexAtX(x);
    return i == null ? null : (layout.value?.points[i]?.t ?? null);
  },
  hover,
);

const hoveredPoint = computed(() => {
  const l = layout.value;
  const t = hover.t.value;
  if (!l || t == null) return null;
  return l.points[nearestPointIndex(l.points, t)] ?? null;
});

const tooltipRows = computed(() => (hoveredPoint.value ? meteogramRows(hoveredPoint.value, labels, props.locale) : []));
const tooltipTitle = computed(() =>
  hoveredPoint.value ? formatTooltipTime(hoveredPoint.value.t, props.timeZone, props.locale) : "",
);

const ariaLabel = computed(() =>
  props.locationName ? `${labels.meteogramAria}: ${props.locationName}` : labels.meteogramAria,
);
</script>

<template>
  <div ref="root" class="meteogram">
    <div v-if="!layout" class="meteogram__empty">{{ labels.noForecast }}</div>

    <div v-else class="meteogram__scroller" @scroll.passive="scrolled = ($event.target as HTMLElement).scrollLeft">
      <svg
        ref="svgRoot"
        class="meteogram__svg"
        :viewBox="`0 0 ${layout.width} ${layout.totalHeight}`"
        :style="{ minWidth: layout.width + 'px' }"
        role="img"
        :aria-label="ariaLabel"
        @pointermove="pointer.onPointerMove"
        @pointerdown="pointer.onPointerDown"
        @pointerleave="pointer.onPointerLeave"
        @pointercancel="pointer.onPointerCancel"
      >
        <defs>
          <symbol :id="arrowId" viewBox="0 0 24 24">
            <path
              fill="currentColor"
              fill-rule="evenodd"
              d="M11.53 3l-.941 12.857L7 15l5.001 6L17 15l-3.587.857L12.471 3h-.941z"
              clip-rule="evenodd"
            />
          </symbol>
        </defs>

        <!-- Night columns, sunset to sunrise, under everything else in both panels -->
        <g class="meteogram__nights">
          <template v-for="column in layout.daylight" :key="'night-' + column.x">
            <template v-if="column.night">
              <rect
                class="meteogram__night"
                :x="column.x"
                :y="layout.topGraphTop"
                :width="column.width"
                :height="layout.topGraphBottom - layout.topGraphTop"
              />
              <rect
                class="meteogram__night"
                :x="column.x"
                :y="layout.bottomGraphTop"
                :width="column.width"
                :height="layout.bottomGraphBottom - layout.bottomGraphTop"
              />
            </template>
          </template>
        </g>

        <!-- Day labels and dividers: local midnight, dashed, so it never reads as a column edge -->
        <g class="meteogram__days">
          <template v-for="(day, i) in layout.dayHeaders" :key="'day-' + day.t">
            <line
              v-if="i > 0"
              class="meteogram__day-divider"
              :x1="day.x"
              :x2="day.x"
              :y1="layout.dayHeaderHeight"
              :y2="layout.bottomGraphBottom"
            />
            <text v-if="day.showLabel" class="meteogram__day-label" :x="day.x + 4" :y="layout.dayHeaderHeight - 8">
              {{ day.label }}
            </text>
          </template>
        </g>

        <!-- Hour labels -->
        <g class="meteogram__hour-ticks">
          <text
            v-for="tick in layout.hourTicks"
            :key="'hour-' + tick.t"
            class="meteogram__hour-label"
            :class="{ 'meteogram__hour-label--day-start': tick.isDayStart }"
            :x="tick.x"
            :y="layout.dayHeaderHeight + layout.hourTickHeight - 6"
            text-anchor="middle"
          >
            {{ tick.label }}
          </text>
        </g>

        <!-- Vertical gridlines: the sunrises and sunsets that bound the columns, in each panel -->
        <g class="meteogram__vgrid">
          <template v-for="x in layout.sunLines" :key="'sun-' + x">
            <line
              :x1="x"
              :x2="x"
              :y1="layout.topGraphTop"
              :y2="layout.topGraphBottom"
              class="meteogram__gridline meteogram__gridline--vertical"
            />
            <line
              :x1="x"
              :x2="x"
              :y1="layout.bottomGraphTop"
              :y2="layout.bottomGraphBottom"
              class="meteogram__gridline meteogram__gridline--vertical"
            />
          </template>
        </g>

        <!-- Frame: side borders and a baseline, one box per graph -->
        <g class="meteogram__frame">
          <line
            :x1="layout.plotLeft"
            :x2="layout.plotLeft"
            :y1="layout.topGraphTop"
            :y2="layout.topGraphBottom"
            class="meteogram__axis-border"
          />
          <line
            :x1="layout.plotRight"
            :x2="layout.plotRight"
            :y1="layout.topGraphTop"
            :y2="layout.topGraphBottom"
            class="meteogram__axis-border"
          />
          <line
            :x1="layout.plotLeft"
            :x2="layout.plotRight"
            :y1="layout.topGraphBottom"
            :y2="layout.topGraphBottom"
            class="meteogram__axis-border"
          />

          <line
            :x1="layout.plotLeft"
            :x2="layout.plotLeft"
            :y1="layout.bottomGraphTop"
            :y2="layout.bottomGraphBottom"
            class="meteogram__axis-border"
          />
          <line
            :x1="layout.plotRight"
            :x2="layout.plotRight"
            :y1="layout.bottomGraphTop"
            :y2="layout.bottomGraphBottom"
            class="meteogram__axis-border"
          />
          <line
            :x1="layout.plotLeft"
            :x2="layout.plotRight"
            :y1="layout.bottomGraphBottom"
            :y2="layout.bottomGraphBottom"
            class="meteogram__axis-border"
          />
        </g>

        <!-- Top graph horizontal gridlines -->
        <g class="meteogram__grid">
          <line
            v-for="tick in layout.tempAxisTicks"
            :key="'grid-' + tick.value"
            :x1="layout.plotLeft"
            :x2="layout.plotRight"
            :y1="tick.y"
            :y2="tick.y"
            class="meteogram__gridline"
          />
          <line
            v-if="layout.tempZeroY != null"
            :x1="layout.plotLeft"
            :x2="layout.plotRight"
            :y1="layout.tempZeroY"
            :y2="layout.tempZeroY"
            class="meteogram__gridline meteogram__gridline--zero"
          />
        </g>

        <!-- Precipitation: each bar spans the period it covers (1 h or 6 h) -->
        <g class="meteogram__precip">
          <rect
            v-for="bar in layout.precipBars"
            :key="'bar-' + bar.t"
            :x="bar.x"
            :y="bar.y"
            :width="bar.width"
            :height="bar.height"
            class="meteogram__precip-bar"
          />
        </g>

        <path :d="layout.temperaturePath" class="meteogram__temp-line" fill="none" />

        <!-- Each bar's amount: above it, or just inside its top where above would reach the icons -->
        <g class="meteogram__precip-labels">
          <template v-for="bar in layout.precipBars" :key="'amount-' + bar.t">
            <text
              v-if="bar.label"
              class="meteogram__precip-label"
              :class="{ 'meteogram__precip-label--inside': bar.labelInside }"
              :x="bar.x + bar.width / 2"
              :y="bar.labelY"
              text-anchor="middle"
            >
              {{ bar.label }}
            </text>
          </template>
        </g>

        <!-- Weather symbols ride the temperature curve. Keep them after every
             gridline and border above: SVG paints in document order. -->
        <g class="meteogram__symbols">
          <template v-for="s in symbols" :key="'symbol-' + s.t">
            <image
              v-if="s.url"
              :href="s.url"
              class="meteogram__symbol-icon"
              :width="layout.iconSize"
              :height="layout.iconSize"
              :x="s.x - layout.iconSize / 2"
              :y="s.y - layout.iconSize / 2"
            />
            <circle v-else class="meteogram__symbol-missing" :cx="s.x" :cy="s.y" :r="layout.iconSize / 4" />
          </template>
        </g>

        <!-- Axis labels: temperature left, precipitation right -->
        <g class="meteogram__axis-labels">
          <text
            v-for="tick in layout.tempAxisTicks"
            :key="'temp-axis-' + tick.value"
            :x="layout.plotLeft - 8"
            :y="tick.y + 4"
            text-anchor="end"
            class="meteogram__axis-label"
          >
            {{ tick.label }}
          </text>

          <text
            v-for="tick in layout.precipAxisTicks"
            :key="'precip-axis-' + tick.value"
            :x="layout.plotRight + 8"
            :y="tick.y + 4"
            text-anchor="start"
            class="meteogram__axis-label"
          >
            {{ tick.label }}
          </text>
        </g>

        <!-- Wind graph -->
        <g class="meteogram__wind-grid">
          <line
            v-for="tick in layout.windAxisTicks"
            :key="'wind-grid-' + tick.value"
            :x1="layout.plotLeft"
            :x2="layout.plotRight"
            :y1="tick.y"
            :y2="tick.y"
            class="meteogram__gridline"
          />
          <text
            v-for="tick in layout.windAxisTicks"
            :key="'wind-axis-' + tick.value"
            :x="layout.plotLeft - 8"
            :y="tick.y + 4"
            text-anchor="end"
            class="meteogram__axis-label"
          >
            {{ tick.label }}
          </text>
        </g>

        <path :d="layout.windSpeedPath" class="meteogram__wind-line" fill="none" />
        <path v-if="layout.windGustPath" :d="layout.windGustPath" class="meteogram__wind-gust-line" fill="none" />

        <!-- Wind arrows. The glyph points down, so rotating by the FROM
             direction points it the way the wind is blowing. -->
        <g class="meteogram__wind-arrows">
          <use
            v-for="tick in layout.windArrowTicks"
            :key="'arrow-' + tick.t"
            :href="'#' + arrowId"
            class="meteogram__wind-arrow"
            width="16"
            height="16"
            :x="tick.x - 8"
            :y="layout.windArrowRowCenterY - 8"
            :transform="`rotate(${tick.direction} ${tick.x} ${layout.windArrowRowCenterY})`"
          />
        </g>

        <line
          v-if="hoveredPoint"
          :x1="layout.xAt(hoveredPoint.t)"
          :x2="layout.xAt(hoveredPoint.t)"
          :y1="layout.dayHeaderHeight"
          :y2="layout.totalHeight"
          class="meteogram__hover-line"
        />
      </svg>
    </div>

    <svg
      v-if="layout && scrolled > 0"
      class="meteogram__held"
      :width="layout.plotLeft"
      :height="layout.totalHeight"
      aria-hidden="true"
    >
      <text
        v-for="tick in [...layout.tempAxisTicks, ...layout.windAxisTicks]"
        :key="`${tick.y}`"
        :x="layout.plotLeft - 8"
        :y="tick.y + 4"
        text-anchor="end"
        class="meteogram__axis-label"
      >
        {{ tick.label }}
      </text>
    </svg>

    <MeteogramTooltip
      v-if="hoveredPoint"
      :title="tooltipTitle"
      :rows="tooltipRows"
      :client-x="hover.clientX.value"
      :client-y="hover.clientY.value"
    />
  </div>
</template>

<style scoped>
.meteogram {
  position: relative;
  min-width: 0;
  font-family: var(--meteogram-font, inherit);
  color: var(--meteogram-text-color, #1a1a1a);
}

.meteogram__empty {
  padding: 2rem;
  text-align: center;
  color: var(--meteogram-muted-color, #767676);
}

.meteogram__scroller {
  overflow-x: auto;
}

/* The left-hand scales, held over the chart as it scrolls under them. */
.meteogram__held {
  position: absolute;
  top: 0;
  left: 0;
  background: var(--meteogram-bg, #fff);
  border-right: 1px solid var(--meteogram-divider-color, #d0d0d0);
  pointer-events: none;
}

.meteogram__svg {
  display: block;
  width: 100%;
  height: auto;
  touch-action: pan-x pan-y;
}

.meteogram__day-divider,
.meteogram__axis-border {
  stroke: var(--meteogram-divider-color, #d0d0d0);
  stroke-width: 1;
}

.meteogram__day-divider {
  stroke-dasharray: 3 3;
}

.meteogram__night {
  fill: var(--meteogram-night-color, rgba(0, 0, 0, 0.06));
}

.meteogram__day-label {
  font-size: 12px;
  font-weight: 600;
  fill: var(--meteogram-text-color, #1a1a1a);
}

.meteogram__hour-label,
.meteogram__axis-label {
  font-size: 10px;
  fill: var(--meteogram-muted-color, #767676);
}

.meteogram__hour-label--day-start {
  font-weight: 700;
  fill: var(--meteogram-text-color, #1a1a1a);
}

.meteogram__gridline {
  stroke: var(--meteogram-grid-color, #eaeaea);
  stroke-width: 1;
}

.meteogram__gridline--zero {
  stroke: var(--meteogram-zero-line-color, #b0b0b0);
  stroke-dasharray: 3 3;
}

.meteogram__gridline--vertical {
  stroke: var(--meteogram-divider-color, #d0d0d0);
}

.meteogram__wind-arrow {
  color: var(--meteogram-wind-color, #3aa66d);
}

.meteogram__precip-bar {
  fill: var(--meteogram-precip-color, #4a90d9);
  opacity: 0.55;
}

.meteogram__precip-label {
  font-size: 9px;
  font-weight: 600;
  fill: var(--meteogram-precip-color, #4a90d9);
  pointer-events: none;
}

.meteogram__precip-label--inside {
  fill: var(--meteogram-precip-label-inside-color, #fff);
}

.meteogram__temp-line {
  stroke: var(--meteogram-temp-color, #e0592a);
  stroke-width: 2.5;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.meteogram__wind-line {
  stroke: var(--meteogram-wind-color, #3aa66d);
  stroke-width: 2;
  stroke-linejoin: round;
}

.meteogram__wind-gust-line {
  stroke: var(--meteogram-wind-gust-color, #3aa66d);
  stroke-width: 1;
  stroke-dasharray: 2 3;
  opacity: 0.7;
}

.meteogram__symbol-missing {
  fill: var(--meteogram-grid-color, #eaeaea);
  stroke: var(--meteogram-divider-color, #d0d0d0);
}

.meteogram__hover-line {
  stroke: var(--meteogram-hover-line-color, #999);
  stroke-width: 1;
  stroke-dasharray: 2 2;
  pointer-events: none;
}
</style>
