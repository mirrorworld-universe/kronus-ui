<script setup lang="ts">
import { useGenesisVault } from "~/composables/queries/useGenesisVault";
import { useMultisig } from "~/composables/queries/useMultisigs";
import { useRefresh } from "~/composables/queries/useRefresh";
import { useTransactions } from "~/composables/queries/useTransactions";
import { usePendingTransactions } from "~/composables/queries/usePendingTransactions";
import type { IMultisig, IVault } from "~/types/squads";
import { useConnection } from "~/composables/useConnection";
import { NETWORK_OPTIONS } from "~/utils/constants";
import { browserStorage, rememberLastVault } from "~/utils/home-route";

const route = useRoute();
const router = useRouter();

const { walletAddress, connected } = useWalletConnection();
const isWalletConnected = computed(() => !!walletAddress.value && connected.value);
const open = ref(false);

const { network, setNetwork } = useConnection();
const networkItems = NETWORK_OPTIONS.map(option => ({ label: `Sonic ${option.value}`, value: option.value }));
const isTestnet = computed(() => network.value === "testnet");

// use mainnet if no network is provided and force URL to update (replace, so Back doesn't return to the bare URL)
if (!route.query.network) {
  router.replace(`${route.path}?network=mainnet`);
}

if (route.query.network && route.query.network !== network.value) {
  setNetwork(route.query.network as Network);
}

// Remember which multisig this wallet has open, so the home page opens it again next time.
watch([() => route.params.genesis_vault, walletAddress, network], ([vault, address, net]) => {
  if (typeof vault === "string" && vault && address) rememberLastVault(browserStorage(), net, address, vault);
}, { immediate: true });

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

const { TRANSACTIONS_PAGE_QUERY_KEY } = await useTransactions();

// Proposals waiting for votes or an execution: the same list the overview shows.
const { data: pendingTransactions, refresh: refreshPending } = usePendingTransactions(multisigAddress);
const pendingTransactionsCount = computed(() => pendingTransactions.value.filter(p => p.status === "Active" || p.status === "Approved").length);
const isTreasuryActiveRoute = computed(() => route.path === `/squads/${genesisVault.value}/treasury?network=${network.value}`);

const assistant = useAssistant();
onMounted(() => assistant.load());

const isTreasuryCollapsed = ref(true);
const links = computed(() => [[{
  label: "Overview",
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
  badge: pendingTransactionsCount.value
    ? { label: String(pendingTransactionsCount.value), color: "warning" as const, variant: "subtle" as const }
    : undefined,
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
  class: isTreasuryActiveRoute.value ? "text-highlighted before:bg-elevated [&>span.iconify]:text-primary" : undefined,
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
  emitter.on("transactions:refresh", () => refreshPending());
});
</script>

<template>
  <Suspense>
    <UDashboardGroup unit="rem">
      <template v-if="isWalletConnected">
        <!-- Testnet gets a brass rule across the top, so it is never mistaken for mainnet. -->
        <div v-if="isTestnet" class="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] bg-warning" aria-hidden="true" />

        <UDashboardSidebar
          id="default"
          v-model:open="open"
          collapsible
          resizable
          :default-size="16"
          :min-size="14"
          :max-size="22"
          :ui="{ header: 'gap-2', footer: 'border-t border-default py-3 flex-col items-stretch gap-2' }"
        >
          <template #header="{ collapsed }">
            <KronusMark :collapsed="collapsed" />
            <UDashboardSearchButton
              v-if="!collapsed"
              collapsed
              class="ms-auto text-muted"
              :kbds="[]"
            />
          </template>

          <template #default="{ collapsed }">
            <MultisigsMenu :collapsed="collapsed" />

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
            <div class="flex items-center gap-1.5" :class="collapsed && 'flex-col'">
              <USelect
                v-if="!collapsed"
                v-model="network"
                :items="networkItems"
                value-key="value"
                aria-label="Network"
                color="neutral"
                variant="ghost"
                class="min-w-0 flex-1"
                :ui="{ base: 'ps-6', leading: 'ps-2.5' }"
              >
                <template #leading>
                  <span class="size-2 rounded-full" :class="isTestnet ? 'bg-warning' : 'bg-primary'" />
                </template>
              </USelect>
              <span
                v-else
                class="size-2 rounded-full"
                :class="isTestnet ? 'bg-warning' : 'bg-primary'"
                :title="`Sonic ${network}`"
              />
              <UColorModeButton color="neutral" variant="ghost" class="text-muted" />
            </div>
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
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-muted" />
      </div>
    </template>
  </Suspense>
</template>
