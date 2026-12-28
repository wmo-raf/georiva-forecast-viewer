<script setup lang="ts">
/** A fader: what it fades, the slider, and its value as a percentage. `value` and `min` are shares, 0 to 1. */
withDefaults(defineProps<{ label: string; value: number; min?: number }>(), { min: 0 });
const emit = defineEmits<{ change: [value: number] }>();
const percent = (share: number) => Math.round(share * 100);
</script>

<template>
  <label class="fader">
    <span>{{ label }}</span>
    <input
      type="range"
      class="wind__slider"
      :min="percent(min)"
      max="100"
      step="5"
      :value="percent(value)"
      :aria-valuetext="`${percent(value)}%`"
      @input="emit('change', Number(($event.target as HTMLInputElement).value) / 100)"
    />
    <span class="fader__value" aria-hidden="true">{{ percent(value) }}%</span>
  </label>
</template>
