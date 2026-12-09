<script setup lang="ts">
import { drawSeal } from "~/utils/key-seal";

// The rosette for one address (see utils/key-seal.ts). Decorative for screen readers: the address
// itself is always shown next to it.
const props = withDefaults(defineProps<{
  address: string;
  /** Pixels. Seals from 40 px up get the braided, engraved version. */
  size?: number;
}>(), { size: 20 });

const detail = computed(() => (props.size >= 40 ? "high" : "low"));
const seal = computed(() => drawSeal(props.address, detail.value));
// About 1.3 px on screen for small seals, a hairline for large ones (the viewBox is 100 wide).
const stroke = computed(() => (detail.value === "high" ? 90 / props.size : 135 / props.size));
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="-50 -50 100 100"
    class="shrink-0 rounded-full"
    aria-hidden="true"
    focusable="false"
  >
    <circle r="50" :style="{ fill: `oklch(var(--k-seal-bg-l) var(--k-seal-bg-c) ${seal.hue})` }" />
    <path
      v-for="(d, i) in seal.paths"
      :key="i"
      :d="d"
      fill="none"
      :stroke-width="stroke"
      stroke-linejoin="round"
      :style="{ stroke: `oklch(var(--k-seal-l) var(--k-seal-c) ${seal.hue})` }"
    />
  </svg>
</template>
