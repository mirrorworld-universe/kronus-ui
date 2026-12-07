<script setup lang="ts">
import { useGenesisVault } from "~/composables/queries/useGenesisVault";
import { useMultisig } from "~/composables/queries/useMultisigs";
import { useRefresh } from "~/composables/queries/useRefresh";
import { useTransactions } from "~/composables/queries/useTransactions";
import type { IMultisig, IVault } from "~/types/squads";
import { useConnection } from "~/composables/useConnection";
import { NETWORK_OPTIONS } from "~/utils/constants";

const route = useRoute();
const router = useRouter();

const { walletAddress, connected } = useWalletConnection();
const isWalletConnected = computed(() => !!walletAddress.value && connected.value);
const open = ref(false);

const { network, setNetwork } = useConnection();
const networkOptions = ref(NETWORK_OPTIONS);

// use mainnet if no network is provided and force URL to update
if (!route.query.network) {
  router.push(`${route.path}?network=mainnet`);
}

if (route.query.network && route.query.network !== network.value) {
  setNetwork(route.query.network as Network);
}

const { genesisVault, treasuryAccounts: treasuryAccountsFallback } = await useGenesisVault();
const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));

const multisig = computed(() => useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value).data.value);

const { refresh: refreshMultisig } = useRefresh(MULTISIG_QUERY_KEY);

watch(() => MULTISIG_QUERY_KEY.value, async (newMultisigQueryKey, oldMultisigQueryKey) => {
  if (newMultisigQueryKey !== oldMultisigQueryKey) {
    console.debug("genesis vault changed. invalidating multisig query data...");
    await refreshMultisig(async () => {
      await useAsyncData(newMultisigQueryKey, () => fetchMultisigByVault(network.value, genesisVault.value));
    });
  }
});

// Watch for network changes and update the connection manager
watch(network, (newNetwork) => {
  if (newNetwork) {
    setNetwork(newNetwork);
    refresh();
    router.push(`/?network=${newNetwork}`);
    // console.log("Network changed to", newNetwork);
    // console.log("Connection established to", connectionManager.getCurrentConnection().rpcEndpoint);
  }
});

const multisigAddress = computed(() => multisig.value?.id || "");
const _ = await useMultisig(multisigAddress);

const CURRENT_MULTISIG_QUERY_KEY = computed(() => keys.vaults(multisigAddress.value, network.value));

const treasuryAccounts = computed(() => (useNuxtData<IVault[]>(CURRENT_MULTISIG_QUERY_KEY.value).data.value!) || treasuryAccountsFallback.value);

const { TRANSACTIONS_PAGE_QUERY_KEY, transactions } = await useTransactions();

const pendingTransactionsCount = computed(() => transactions.value.filter(tx => tx.proposal?.status.__kind === "Active").length);
const isTreasuryActiveRoute = computed(() => route.path === `/squads/${genesisVault.value}/treasury?network=${network.value}`);

const assistant = useAssistant();
onMounted(() => assistant.load());

const isTreasuryCollapsed = ref(true);
const links = computed(() => [[{
  label: "Dashboard",
  icon: "i-lucide-layout-dashboard",
  to: `/squads/${genesisVault.value}/home?network=${network.value}`,
  onSelect: () => {
    open.value = false;
  }
},
{
  label: "Transactions",
  icon: "i-lucide-zap",
  to: `/squads/${genesisVault.value}/transactions?network=${network.value}`,
  badge: pendingTransactionsCount.value,
  onSelect: () => {
    open.value = false;
  }
},
{
  label: "Members",
  to: `/squads/${genesisVault.value}/members?network=${network.value}`,
  icon: "i-lucide-users",
  onSelect: () => {
    open.value = false;
  }
},
{
  label: "Treasury",
  icon: "i-lucide-wallet-cards",
  to: `/squads/${genesisVault.value}/treasury?network=${network.value}`,
  type: "link",
  as: "a",
  class: isTreasuryActiveRoute.value ? `text-(--ui-primary) hover:text-(--ui-primary) before:bg-(--ui-bg-elevated) [&>span.iconify]:text-(--ui-primary)` : undefined,
  onSelect: (e: Event) => {
    e.preventDefault();
    open.value = false;
    router.push(`/squads/${genesisVault.value}/treasury?network=${network.value}`);
  },
  open: isTreasuryCollapsed.value,
  defaultOpen: true,
  children: treasuryAccounts.value?.map(account => ({
    label: account.name.length > 20 ? `${account.name.slice(0, 20)}...` : account.name,
    to: `/squads/${genesisVault.value}/treasury/${account.publicKey}?network=${network.value}`,
    icon: "i-lucide-wallet",
    onSelect: () => {
      open.value = false;
    }
  })) || [],
},
// Shown only when the API has the assistant set up.
...(assistant.enabled.value
  ? [{
      label: "Ask the assistant",
      icon: "i-lucide-sparkles",
      onSelect: () => {
        open.value = false;
        assistant.ask();
      }
    }]
  : []),
], []]);

const groups = computed(() => [{
  id: "links",
  label: "Go to",
  items: links.value.flat()
}, {
  id: "code",
  label: "Code",
  items: [{
    id: "source",
    label: "View Source",
    icon: "i-simple-icons-github",
    to: `https://github.com/mirrorworld-universe/kronus-ui`,
  }]
}]);

const { refresh } = useRefresh(TRANSACTIONS_PAGE_QUERY_KEY);

onMounted(() => {
  emitter.on("transactions:refresh", refresh);
});
</script>

<template>
  <Suspense>
    <UDashboardGroup unit="rem">
      <template v-if="isWalletConnected">
        <UDashboardSidebar
          id="default"
          v-model:open="open"
          collapsible
          resizable
          class="bg-(--ui-bg-elevated)/25"
          :ui="{ footer: 'lg:border-t lg:border-(--ui-border)' }"
        >
          <template #header="{ collapsed }">
            <MultisigsMenu :collapsed="collapsed" />
          </template>

          <template #default="{ collapsed }">
            <UFormField label="Network" class="w-full mb-2">
              <USelect
                v-model="network"
                :items="networkOptions.map(option => option.value)"
                placeholder="Select network"
                class="w-full"
              />
            </UFormField>
            <UDashboardSearchButton :collapsed="collapsed" class="bg-transparent ring-(--ui-border)" />

            <UNavigationMenu
              :collapsed="collapsed"
              :items="links[0] as any"
              orientation="vertical"
            />

            <UNavigationMenu
              :collapsed="collapsed"
              :items="links[1] as any"
              orientation="vertical"
              class="mt-auto"
            />
          </template>

          <template #footer="{ collapsed }">
            <UserMenu :collapsed="collapsed" />
          </template>
        </UDashboardSidebar>

        <UDashboardSearch :groups="groups" />

        <slot />

        <template v-if="multisigAddress">
          <MultisigSendTokensModal :multisig-address="multisigAddress" />
          <AssistantPanel v-if="assistant.enabled.value" :multisig-address="multisigAddress" />
        </template>
      </template>
      <template v-else>
        <HomeConnectWallet />
      </template>
    </UDashboardGroup>

    <template #fallback>
      <div class="h-screen flex flex-col justify-center items-center gap-5 w-full">
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin" />
      </div>
    </template>
  </Suspense>
</template>
