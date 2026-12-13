<script setup lang="ts">
// The Kronus wordmark: the name set wide, with the program's own seal as the mark.
withDefaults(defineProps<{ collapsed?: boolean }>(), { collapsed: false });
</script>

<template>
  <span class="inline-flex items-center gap-2.5 text-highlighted">
    <KeySeal :address="SQUADS_V4_PROGRAM_ID.toBase58()" :size="26" />
    <span v-if="!collapsed" class="text-[0.9375rem] font-semibold tracking-[0.02em] [font-stretch:125%]">Kronus</span>
  </span>
</template>
