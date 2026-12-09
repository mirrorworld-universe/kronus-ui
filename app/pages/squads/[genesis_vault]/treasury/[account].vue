<script setup lang="ts">
import { useWallet } from "solana-wallets-vue";
import WalletConnectButton from "~/components/WalletConnectButton.vue";
import TokensTable from "~/components/multisig/TokensTable.vue";
import { useAccountBalancesData } from "~/composables/queries/useVaultBalances";
import type { IMultisig, IVault } from "~/types/squads";

const wallet = useWallet();
const route = useRoute();

const genesisVault = computed(() => route.params.genesis_vault as string);
const vaultAccount = computed(() => route.params.account as string);

const { network } = useConnection();

const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));
const { data: multisig } = await useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value);

const multisigAddress = computed(() => multisig.value!.id);
const VAULTS_QUERY_KEY = computed(() => keys.vaults(multisigAddress.value, network.value));
const { data } = useNuxtData<IVault[]>(VAULTS_QUERY_KEY.value);

const VAULT_BALANCES_QUERY_KEY = computed(() => keys.tokenBalances(vaultAccount.value, network.value));
const { data: vaultBalances } = useNuxtData<FormattedTokenBalanceWithPrice[]>(VAULT_BALANCES_QUERY_KEY.value);
// const { refresh } = useRefresh(VAULT_BALANCES_QUERY_KEY);
const pending = ref(false);
watchOnce(vaultBalances, async (balancesData) => {
  if (!balancesData) {
    pending.value = true;
    await useAccountBalancesData(vaultAccount.value, network.value);
    pending.value = false;
  }
}, {
  immediate: true
});

const vaults = computed(() => (data.value || []).map(vault => ({
  name: vault.name,
  address: vault.publicKey,
  vault_index: vault.vaultIndex,
  balance: 0,
})).sort((a, b) => a.vault_index - b.vault_index));

const currentVault = computed(() => vaults.value.find(v => v.address === vaultAccount.value));
</script>

<template>
  <Suspense>
    <UDashboardPanel :id="`treasury-${currentVault?.address}`">
      <template #header>
        <UDashboardNavbar title="Treasury" :ui="{ right: 'gap-3' }">
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>

          <template #right>
            <WalletConnectButton />
          </template>
        </UDashboardNavbar>
      </template>

      <template #body>
        <div class="mx-auto w-full max-w-6xl">
          <div v-if="pending" class="flex justify-center py-8">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin text-muted" />
          </div>
          <TokensTable v-else-if="wallet?.connected.value" :multisig-address="multisigAddress" />
        </div>
      </template>
    </UDashboardPanel>
    <template #fallback>
      <div class="h-screen flex flex-col justify-center items-center gap-5">
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin" />
        <div class="text-xs text-muted">
          Loading the account…
        </div>
      </div>
    </template>
  </Suspense>
</template>
