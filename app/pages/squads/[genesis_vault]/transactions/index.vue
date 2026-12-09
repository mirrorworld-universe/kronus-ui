<script setup lang="ts">
import TransactionsTable from "~/components/multisig/TransactionsTable.vue";
import WalletConnectButton from "~/components/WalletConnectButton.vue";
import { useTransactions, TRANSACTIONS_PER_PAGE } from "~/composables/queries/useTransactions";

defineRouteRules({
  ssr: false
});

const { page, goToPage: to, totalTransactions, parsedTransactions, multisigAddress, TRANSACTIONS_PAGE_QUERY_KEY } = await useTransactions();
</script>

<template>
  <Suspense>
    <UDashboardPanel id="transactions">
      <template #header>
        <UDashboardNavbar title="Transactions" :ui="{ right: 'gap-3' }">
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
          <TransactionsTable :multisig-pda="multisigAddress" :transactions="parsedTransactions" :transactions-query-key="TRANSACTIONS_PAGE_QUERY_KEY" />
          <UPagination
            v-if="totalTransactions > TRANSACTIONS_PER_PAGE"
            :default-page="1"
            :page="page"
            :items-per-page="TRANSACTIONS_PER_PAGE"
            :total="totalTransactions"
            :to="to"
            :sibling-count="2"
            color="neutral"
            variant="ghost"
            active-color="neutral"
            active-variant="outline"
            class="figures"
          />
        </div>
      </template>
    </UDashboardPanel>
    <template #fallback>
      <div class="h-screen flex flex-col justify-center items-center gap-5 w-full">
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin" />
        <div class="text-xs text-muted">
          Loading transactions…
        </div>
      </div>
    </template>
  </Suspense>
</template>
