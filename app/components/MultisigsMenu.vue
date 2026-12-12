<script setup lang="ts">
import { useGenesisVault } from "~/composables/queries/useGenesisVault";
import { useRefresh } from "~/composables/queries/useRefresh";
import type { IMultisig } from "~/types/squads";

defineProps<{
  collapsed?: boolean;
}>();

const router = useRouter();
const route = useRoute();

const { network, setNetwork } = useConnection();

if (route.query.network && route.query.network !== network.value) {
  setNetwork(route.query.network as Network);
}

const { genesisVault } = await useGenesisVault();
const { walletAddress } = await useWalletConnection();
const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));
const MULTISIGS_BY_MEMBER_QUERY_KEY = computed(() => keys.multisigsByMember(walletAddress.value!, network.value));

await useAsyncData(MULTISIG_QUERY_KEY.value, () => fetchMultisigByVault(network.value, genesisVault.value));

const { data: multisigs } = await useNuxtData<IMultisig[]>(MULTISIGS_BY_MEMBER_QUERY_KEY.value);
const currentMultisig = computed(() => useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value).data.value);

const { refresh: refreshMultisig } = useRefresh(MULTISIG_QUERY_KEY);

watch(() => MULTISIG_QUERY_KEY.value, async (newMultisigQueryKey, oldMultisigQueryKey) => {
  if (newMultisigQueryKey !== oldMultisigQueryKey) {
    console.debug("genesis vault changed. invalidating multisig query data...");
    await refreshMultisig(async () => {
      await useAsyncData(newMultisigQueryKey, () => fetchMultisigByVault(network.value, genesisVault.value));
    });
  }
}, {
  flush: "pre"
});

const CREATE_NEW_MULTISIG_ITEM = {
  icon: "i-lucide-circle-plus",
  label: "Create a multisig",
  to: "/create",
};
const IMPORT_MULTISIG_ITEM = {
  icon: "i-lucide-download",
  label: "Import a multisig",
  to: "/import",
};

const multisigsList = computed(() => (multisigs.value || []));
const selectedMultisig = computed(() => currentMultisig.value);

const items = computed(() => {
  return [multisigsList.value.map(multisig => ({
    label: multisig.name,
    slot: "multisig" as const,
    multisig,
    async onSelect() {
      await router.push(`/squads/${multisig.firstVault}/home?network=${network.value}`);
    }
  })), [CREATE_NEW_MULTISIG_ITEM, IMPORT_MULTISIG_ITEM]];
});

const quorum = (m: IMultisig | null | undefined) => (m ? `${m.threshold} of ${m.voterCount || m.memberCount}` : "");
</script>

<template>
  <div class="w-full">
    <div v-if="!multisigsList.length" class="flex flex-col gap-1.5">
      <UButton
        v-bind="CREATE_NEW_MULTISIG_ITEM"
        color="neutral"
        variant="outline"
        block
        :square="collapsed"
        :label="collapsed ? undefined : CREATE_NEW_MULTISIG_ITEM.label"
        class="justify-start"
      />
      <UButton
        v-bind="IMPORT_MULTISIG_ITEM"
        color="neutral"
        variant="ghost"
        block
        :square="collapsed"
        :label="collapsed ? undefined : IMPORT_MULTISIG_ITEM.label"
        class="justify-start"
      />
    </div>
    <UDropdownMenu
      v-else
      :items="items"
      :content="{ align: 'start', collisionPadding: 12 }"
      :ui="{ content: collapsed ? 'w-64' : 'w-(--reka-dropdown-menu-trigger-width) min-w-64' }"
    >
      <button
        type="button"
        class="group flex w-full items-center gap-3 rounded-lg p-2 text-start ring ring-default transition-colors hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-primary data-[state=open]:bg-elevated/60"
        :class="collapsed ? 'justify-center ring-0 p-1' : 'bg-default'"
        :aria-label="`Switch multisig. Current: ${selectedMultisig?.name ?? 'none'}`"
      >
        <KeySeal v-if="selectedMultisig" :address="selectedMultisig.publicKey" :size="collapsed ? 28 : 34" />
        <span v-if="!collapsed" class="min-w-0 flex-1">
          <span v-if="selectedMultisig?.labelled" class="block truncate text-sm font-semibold text-highlighted">{{ selectedMultisig.name }}</span>
          <AddressLabel
            v-else-if="selectedMultisig"
            :address="selectedMultisig.publicKey"
            :seal="0"
            class="block"
          />
          <span class="block truncate text-xs text-muted">
            <span class="figures">{{ quorum(selectedMultisig) }}</span> to approve
          </span>
        </span>
        <UIcon v-if="!collapsed" name="i-lucide-chevrons-up-down" class="size-4 shrink-0 text-dimmed group-hover:text-muted" />
      </button>

      <template #multisig="{ item }">
        <KeySeal :address="item.multisig.publicKey" :size="22" />
        <span class="min-w-0 flex-1">
          <span v-if="item.multisig.labelled" class="block truncate">{{ item.label }}</span>
          <AddressLabel
            v-else
            :address="item.multisig.publicKey"
            :seal="0"
            class="block"
          />
          <span class="block text-xs text-muted figures">{{ quorum(item.multisig) }}</span>
        </span>
        <UBadge
          v-if="item.multisig.openProposals"
          color="warning"
          variant="subtle"
          size="sm"
          class="figures"
          :label="String(item.multisig.openProposals)"
          :aria-label="`${item.multisig.openProposals} open proposals`"
        />
        <UIcon v-if="item.multisig.publicKey === selectedMultisig?.publicKey" name="i-lucide-check" class="size-4 text-primary" />
      </template>
    </UDropdownMenu>
  </div>
</template>
