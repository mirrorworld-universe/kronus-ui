<script setup lang="ts">
// A proposal's state. Only the states that ask something of the members (voting, ready to execute)
// are tinted; settled ones are plain text, so the eye goes to what is still open.
const props = defineProps<{ status: string }>();

const STATES: Record<string, { label: string; icon: string; tone: "warning" | "primary" | "info" | "error" | "quiet" }> = {
  Draft: { label: "Draft", icon: "i-lucide-file-pen-line", tone: "quiet" },
  Active: { label: "Voting", icon: "i-lucide-pen-line", tone: "warning" },
  Approved: { label: "Ready", icon: "i-lucide-check-check", tone: "primary" },
  Executing: { label: "Executing", icon: "i-lucide-loader", tone: "info" },
  Executed: { label: "Executed", icon: "i-lucide-check", tone: "quiet" },
  Rejected: { label: "Rejected", icon: "i-lucide-x", tone: "error" },
  Cancelled: { label: "Cancelled", icon: "i-lucide-ban", tone: "quiet" },
  Stale: { label: "Stale", icon: "i-lucide-clock-alert", tone: "quiet" },
  None: { label: "No proposal", icon: "i-lucide-minus", tone: "quiet" },
};

const state = computed(() => STATES[props.status] ?? { label: props.status, icon: "i-lucide-circle", tone: "quiet" as const });

const TONES = {
  warning: "bg-warning/12 text-warning ring-1 ring-inset ring-warning/25",
  primary: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/25",
  info: "bg-info/10 text-info ring-1 ring-inset ring-info/25",
  error: "text-error",
  quiet: "text-muted",
};
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium whitespace-nowrap"
    :class="[TONES[state.tone], state.tone === 'error' || state.tone === 'quiet' ? 'py-0.5' : 'px-1.5 py-0.5']"
  >
    <UIcon :name="state.icon" class="size-3.5 shrink-0" />
    {{ state.label }}
  </span>
</template>
