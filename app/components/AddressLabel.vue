<script setup lang="ts">
// An address as Kronus shows it everywhere: its key seal, then the characters in a hyperlegible mono
// with the first and last four emphasised (the ones people compare). "full" prints every character
// in groups of four. The full address is always in the tooltip, the copy button and the link.
const props = withDefaults(defineProps<{
  address: string;
  format?: "short" | "full";
  /** Seal size in pixels; 0 hides it. */
  seal?: number;
  copy?: boolean;
  /** Link the address to the explorer. */
  link?: boolean;
}>(), { format: "short", seal: 18, copy: false, link: false });

const toast = useToast();

const groups = computed(() => props.address.match(/.{1,4}/g) ?? []);
const head = computed(() => props.address.slice(0, 4));
const tail = computed(() => props.address.slice(-4));

async function copyAddress() {
  try {
    await navigator.clipboard.writeText(props.address);
    toast.add({ title: "Address copied", description: props.address, icon: "i-lucide-copy-check", color: "neutral" });
  } catch {
    toast.add({ title: "Couldn't copy the address", description: "Your browser blocked the clipboard.", color: "error" });
  }
}
</script>

<template>
  <!-- relative: holds the sr-only word, which would otherwise be placed against the dashboard panel
       outside the scrolling body and make the fixed layout scrollable by keyboard focus. -->
  <span class="relative inline-flex min-w-0 items-center gap-2 align-middle">
    <KeySeal v-if="seal" :address="address" :size="seal" />
    <component
      :is="link ? 'a' : 'span'"
      :href="link ? createSolanaExplorerUrl(address) : undefined"
      :target="link ? '_blank' : undefined"
      :rel="link ? 'noopener noreferrer' : undefined"
      :title="address"
      class="key-text min-w-0 text-[0.8125rem] leading-5"
      :class="[
        link && 'rounded-xs underline decoration-dotted decoration-(--ui-border-accented) underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-primary',
        format === 'full' ? 'whitespace-normal' : 'whitespace-nowrap',
      ]"
    >
      <template v-if="format === 'short'">
        <span class="text-highlighted">{{ head }}</span><span class="text-dimmed" aria-hidden="true">…</span><span class="sr-only"> ending </span><span class="text-highlighted">{{ tail }}</span>
      </template>
      <template v-else>
        <span
          v-for="(group, i) in groups"
          :key="i"
          class="inline-block"
          :class="[
            i === 0 || i === groups.length - 1 ? 'text-highlighted' : 'text-toned',
            i < groups.length - 1 && 'me-[0.35em]',
          ]"
        >{{ group }}</span>
      </template>
    </component>
    <UButton
      v-if="copy"
      icon="i-lucide-copy"
      color="neutral"
      variant="ghost"
      size="xs"
      square
      class="-my-1 text-dimmed hover:text-default"
      :aria-label="`Copy ${address}`"
      @click.stop.prevent="copyAddress"
    />
  </span>
</template>
