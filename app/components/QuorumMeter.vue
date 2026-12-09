<script setup lang="ts">
// Votes on a proposal, one cell per member who can vote. Approvals fill from the left and need
// `threshold` cells; rejections fill from the right and need `voters - threshold + 1`. Both sides
// race for the same cell, drawn taller: whoever fills it decides the proposal.
const props = withDefaults(defineProps<{
  approved: number;
  rejected?: number;
  threshold: number;
  voters: number;
  /** Hide the count next to the cells. */
  bare?: boolean;
}>(), { rejected: 0, bare: false });

const voters = computed(() => Math.max(props.voters, props.threshold, props.approved + props.rejected, 1));
const cutoff = computed(() => Math.max(1, voters.value - props.threshold + 1));
const decidingCell = computed(() => props.threshold - 1);

const cells = computed(() => Array.from({ length: voters.value }, (_, i) => ({
  state: i < props.approved ? "approve" : i >= voters.value - props.rejected ? "reject" : "empty",
  deciding: i === decidingCell.value,
})));

const label = computed(() => {
  const parts = [`${props.approved} of ${props.threshold} approvals`];
  if (props.rejected) parts.push(`${props.rejected} of ${cutoff.value} rejections`);
  return parts.join(", ");
});
</script>

<template>
  <span
    class="inline-flex items-center gap-2.5"
    role="img"
    :aria-label="label"
    :title="label"
  >
    <span class="flex items-center" :class="voters > 16 ? 'gap-px' : 'gap-[3px]'">
      <span
        v-for="(cell, i) in cells"
        :key="i"
        class="rounded-[1.5px]"
        :class="[
          voters > 16 ? 'w-1' : 'w-1.5',
          cell.deciding ? 'h-[1.125rem]' : 'h-3',
          cell.state === 'approve' ? 'bg-primary' : cell.state === 'reject' ? 'bg-error' : cell.deciding ? 'bg-transparent ring-1 ring-inset ring-(--ui-border-accented)' : 'bg-accented',
        ]"
      />
    </span>
    <span v-if="!bare" class="figures text-xs text-muted">
      <span class="text-highlighted">{{ approved }}</span>/{{ threshold }}
    </span>
  </span>
</template>
