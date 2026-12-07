<script setup lang="ts">
import type { IMember } from "~/types/squads";

const props = defineProps<{
  member: IMember;
  /** The connected wallet is this member. */
  you?: boolean;
}>();

const toast = useToast();

const copyToClipboard = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.add({
      title: "Copied to clipboard!",
      icon: "i-lucide-circle-check",
      color: "success",
    });
  } catch (err) {
    console.error("Failed to copy to clipboard:", err);
  }
};

const truncatedPublicKey = computed(() => truncateMiddle(props.member.public_key));
</script>

<template>
  <UCard variant="soft">
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-start gap-2">
        <UBadge
          v-for="(role, i) in member.roles"
          :key="`role-${member.public_key}-${role}-${i}`"
          color="neutral"
          variant="soft"
          class="rounded-full"
        >
          {{ role }}
        </UBadge>
        <UBadge
          v-if="!member.roles.length"
          color="warning"
          variant="soft"
          class="rounded-full"
        >
          No permissions
        </UBadge>
      </div>
      <div class="flex items-center gap-3">
        <UAvatar icon="i-lucide-user" />
        <span class="font-mono text-sm" :title="member.public_key">{{ truncatedPublicKey }}</span>
        <UBadge
          v-if="you"
          color="primary"
          variant="subtle"
          size="sm"
        >
          You
        </UBadge>
        <UButton
          class="ms-auto text-muted hover:text-default"
          icon="i-lucide-copy"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Copy address"
          @click="() => copyToClipboard(member.public_key)"
        />
      </div>
    </div>
  </UCard>
</template>
