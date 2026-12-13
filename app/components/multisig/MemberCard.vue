<script setup lang="ts">
import type { IMember } from "~/types/squads";

// One member as a row: seal and address, who they are to you, and what Squads lets them do.
const props = defineProps<{
  member: IMember;
  /** The connected wallet is this member. */
  you?: boolean;
  /** This member is also the config authority (can change the multisig without a vote). */
  configAuthority?: boolean;
}>();

const PERMISSIONS = [
  { bit: 1, label: "Propose" },
  { bit: 2, label: "Vote" },
  { bit: 4, label: "Execute" },
] as const;

const permissions = computed(() => PERMISSIONS.map(p => ({ ...p, granted: (props.member.mask & p.bit) !== 0 })));
</script>

<template>
  <li class="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-5">
    <div class="flex min-w-0 grow basis-64 items-center gap-3">
      <AddressLabel
        :address="member.public_key"
        :seal="28"
        copy
        link
      />
      <UBadge
        v-if="you"
        color="primary"
        variant="subtle"
        size="sm"
        label="You"
      />
      <UBadge
        v-if="configAuthority"
        color="warning"
        variant="subtle"
        size="sm"
        icon="i-lucide-key-round"
        label="Config authority"
      />
    </div>
    <ul class="flex items-center gap-4 text-xs" :aria-label="`Permissions of ${member.public_key}`">
      <li
        v-for="permission in permissions"
        :key="permission.bit"
        class="relative inline-flex items-center gap-1"
        :class="permission.granted ? 'text-toned' : 'text-dimmed line-through'"
      >
        <UIcon :name="permission.granted ? 'i-lucide-check' : 'i-lucide-minus'" class="size-3.5" :class="permission.granted && 'text-primary'" />
        {{ permission.label }}
        <span v-if="!permission.granted" class="sr-only">(not allowed)</span>
      </li>
    </ul>
  </li>
</template>
