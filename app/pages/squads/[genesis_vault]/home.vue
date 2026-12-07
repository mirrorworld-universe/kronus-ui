<script setup lang="ts">
// import { useWallet } from "solana-wallets-vue";

import WalletConnectButton from "~/components/WalletConnectButton.vue";
import { useGenesisVault } from "~/composables/queries/useGenesisVault";
import { useMultisig } from "~/composables/queries/useMultisigs";
import { useRefresh } from "~/composables/queries/useRefresh";
import type { IMultisig } from "~/types/squads";
import { useVaultBalances } from "~/composables/queries/useVaultBalances";
import { describeValue } from "~/utils/token-balances";

// const wallet = useWallet();

defineRouteRules({
  ssr: false
});

const route = useRoute();

const { network, setNetwork } = useConnection();

if (route.query.network && route.query.network !== network.value) {
  console.log(`network mismatch, setting network to ${route.query.network}`);
  setNetwork(route.query.network as Network);
}

const genesisVault = computed(() => route.params.genesis_vault as string);

const { treasuryAccounts } = await useGenesisVault();

const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));
const { data: multisig } = await useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value);
const { refresh } = await useRefresh(MULTISIG_QUERY_KEY);

watch(network, (newNetwork) => {
  if (newNetwork) {
    refresh();
    setNetwork(newNetwork);
  }
});

watchOnce(multisig, async (multisigData) => {
  if (!multisigData) await refresh();
}, {
  immediate: true
});

const multisigAddress = computed(() => multisig.value?.id || "");

const warnings = computed(() => multisigWarnings(multisig.value));

const onchainMultisig = await useMultisig(multisigAddress, qk => console.log("home:useMultisig:queryKey", qk));

const prettifiedData = computed(() => onchainMultisig.value);
const computedMultisigData = computed(() => ({
  address: genesisVault.value,
  members: (prettifiedData.value?.members || []),
  threshold: prettifiedData.value?.threshold || 0,
}));

const threshold = computed(() => {
  return `${computedMultisigData.value.threshold} / ${computedMultisigData.value.members.length}`;
});

const vaults = computed(() => [...(treasuryAccounts.value || [])].sort((a, b) => a.vaultIndex - b.vaultIndex));

// Every account's balances, loaded here so the total never depends on which pages were opened first.
const { balances, loading: balancesLoading, failed: balancesFailed } = useVaultBalances(() => vaults.value.map(v => v.publicKey));

// All accounts' balances together; a token without a price is named, not counted as $0.
const totalMultisigsValue = computed(() => describeValue(Object.values(balances.value).flatMap(b => b.tokens)));

const accounts = computed(() => vaults.value.map((vault) => {
  const b = balances.value[vault.publicKey];
  return {
    name: vault.name,
    address: vault.publicKey,
    to: `/squads/${genesisVault.value}/treasury/${vault.publicKey}?network=${network.value}`,
    loading: b?.loading ?? true,
    failed: b?.failed ?? false,
    value: b ? describeValue(b.tokens).label : "",
  };
}));

const stats = computed(() => {
  const total = totalMultisigsValue.value;
  const notes = [
    total.detail,
    total.usd === null ? "no USD prices available" : null,
    balancesFailed.value ? `${balancesFailed.value} account${balancesFailed.value === 1 ? "" : "s"} couldn't be loaded` : null,
  ].filter(Boolean).join(" · ");
  return [
    { name: "Total balance", value: total.headline, detail: notes || null, loading: balancesLoading.value },
    { name: "Members", value: String(computedMultisigData.value.members.length), detail: null, loading: !onchainMultisig.value },
    { name: "Threshold", value: threshold.value, detail: "approvals needed to execute", loading: !onchainMultisig.value },
  ];
});
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <UDashboardNavbar title="Dashboard" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <WalletConnectButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-6xl space-y-6">
        <UAlert
          v-for="warning in warnings"
          :key="warning.title"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="warning.title"
          :description="warning.description"
        />

        <div class="grid gap-4 sm:grid-cols-3">
          <UCard v-for="stat in stats" :key="stat.name">
            <p class="text-sm font-medium text-muted">
              {{ stat.name }}
            </p>
            <USkeleton v-if="stat.loading" class="mt-3 h-8 w-32" />
            <p v-else class="mt-2 truncate text-3xl font-semibold tracking-tight text-highlighted" :title="stat.value">
              {{ stat.value }}
            </p>
            <p v-if="stat.detail && !stat.loading" class="mt-1 text-sm text-muted">
              {{ stat.detail }}
            </p>
          </UCard>
        </div>

        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="font-semibold text-highlighted">
                Accounts
              </h2>
              <UButton
                :to="`/squads/${genesisVault}/treasury?network=${network}`"
                label="Open treasury"
                color="neutral"
                variant="ghost"
                size="sm"
                trailing-icon="i-lucide-arrow-right"
              />
            </div>
          </template>
          <ul class="divide-y divide-default">
            <li v-for="account in accounts" :key="account.address">
              <NuxtLink :to="account.to" class="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-elevated/50 sm:px-6">
                <div class="min-w-0">
                  <p class="truncate text-sm font-medium text-highlighted">
                    {{ account.name }}
                  </p>
                  <p class="font-mono text-xs text-muted">
                    {{ truncateMiddle(account.address) }}
                  </p>
                </div>
                <USkeleton v-if="account.loading" class="h-4 w-24" />
                <span v-else-if="account.failed" class="text-sm text-error">Couldn't load</span>
                <span v-else class="text-sm tabular-nums text-default">{{ account.value }}</span>
              </NuxtLink>
            </li>
          </ul>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
