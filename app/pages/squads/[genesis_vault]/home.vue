<script setup lang="ts">
import WalletConnectButton from "~/components/WalletConnectButton.vue";
import { useGenesisVault } from "~/composables/queries/useGenesisVault";
import { useMultisig } from "~/composables/queries/useMultisigs";
import { usePendingTransactions } from "~/composables/queries/usePendingTransactions";
import { useRefresh } from "~/composables/queries/useRefresh";
import type { IMultisig } from "~/types/squads";
import { useVaultBalances } from "~/composables/queries/useVaultBalances";
import { SOL_MINT, describeValue } from "~/utils/token-balances";
import type { FormattedTokenBalanceWithPrice } from "~/utils/token-balances";
import { summarizeTransaction } from "~/utils/transaction-summary";

defineRouteRules({
  ssr: false
});

const route = useRoute();

const { network, setNetwork } = useConnection();

if (route.query.network && route.query.network !== network.value) {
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

// The chain's view of members and threshold; the backend's copy fills in until it arrives.
const onchainMultisig = await useMultisig(multisigAddress);
const threshold = computed(() => onchainMultisig.value?.threshold ?? multisig.value?.threshold ?? 0);
const voters = computed(() => {
  const members = onchainMultisig.value?.members;
  return members ? members.filter(m => (m.permissions.mask & 2) === 2).length : multisig.value?.voterCount ?? 0;
});

const links = computed(() => ({
  transactions: `/squads/${genesisVault.value}/transactions?network=${network.value}`,
  treasury: `/squads/${genesisVault.value}/treasury?network=${network.value}`,
}));

const vaults = computed(() => [...(treasuryAccounts.value || [])].sort((a, b) => a.vaultIndex - b.vaultIndex));

// Every account's balances, loaded here so the total never depends on which pages were opened first.
const { balances, loading: balancesLoading, failed: balancesFailed } = useVaultBalances(() => vaults.value.map(v => v.publicKey));
const allTokens = computed(() => Object.values(balances.value).flatMap(b => b.tokens));

// All accounts together; a token without a price is named, not counted as $0.
const total = computed(() => describeValue(allTokens.value));
// Accounts whose balances haven't arrived yet: until then the total is partial, and says so.
const accountsLoading = computed(() => Object.values(balances.value).filter(b => b.loading).length);

const holdingsLine = computed(() => [
  `Held across ${vaults.value.length} account${vaults.value.length === 1 ? "" : "s"}.`,
  accountsLoading.value ? `Still reading ${accountsLoading.value} of them…` : null,
  total.value.detail ? `Plus ${total.value.detail.replace(/^\+\s*/, "")}.` : null,
  total.value.usd === null && !balancesLoading.value ? "No USD prices available." : null,
  balancesFailed.value ? `${balancesFailed.value} account${balancesFailed.value === 1 ? "" : "s"} couldn't be loaded.` : null,
].filter(Boolean).join(" "));

const solOf = (tokens: FormattedTokenBalanceWithPrice[]) => tokens.filter(t => t.mint === SOL_MINT).reduce((sum, t) => sum + t.uiAmount, 0);

// Each account's part of the whole, once every account has loaded: by USD value when every token
// has a price (as on the treasury page), otherwise by SOL held.
const shareBasis = computed(() => balancesLoading.value
  ? null
  : total.value.complete && total.value.usd ? "usd" : solOf(allTokens.value) > 0 ? "sol" : null);

const accounts = computed(() => vaults.value.map((vault) => {
  const b = balances.value[vault.publicKey];
  const value = b ? describeValue(b.tokens) : null;
  let share: number | null = null;
  if (b && !b.loading && !b.failed) {
    if (shareBasis.value === "usd" && value?.usd != null) share = value.usd / total.value.usd!;
    if (shareBasis.value === "sol") share = solOf(b.tokens) / solOf(allTokens.value);
  }
  return {
    name: vault.name,
    address: vault.publicKey,
    to: `/squads/${genesisVault.value}/treasury/${vault.publicKey}?network=${network.value}`,
    loading: b?.loading ?? true,
    failed: b?.failed ?? false,
    headline: value?.headline ?? "",
    detail: value?.detail ?? null,
    share,
  };
}));

const percent = (share: number) => share >= 0.995 ? "100%" : share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`;

// Proposals that still need votes or an execution.
const { data: pendingData, status: pendingStatus, refresh: refreshPending } = usePendingTransactions(multisigAddress);
const pending = computed(() => pendingData.value.map(p => ({
  ...p,
  summary: summarizeTransaction(p.metadata, allTokens.value, { loading: balancesLoading.value }),
  lockedUntil: p.status === "Approved" && p.timeLockEndsAt && Date.parse(p.timeLockEndsAt) > Date.now()
    ? new Date(p.timeLockEndsAt)
    : null,
})));
const waitingCount = computed(() => pending.value.filter(p => p.status === "Active" || p.status === "Approved").length);
// The newest few; the rest are one click away.
const shownPending = computed(() => pending.value.slice(0, 6));
const morePending = computed(() => pending.value.length - shownPending.value.length);

const timeLock = computed(() => multisig.value?.timeLock ?? 0);
</script>

<template>
  <UDashboardPanel id="overview">
    <template #header>
      <UDashboardNavbar title="Overview" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <WalletConnectButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-6xl space-y-10">
        <!-- Who this is, what it holds, and what it takes to move it. -->
        <section class="grid gap-x-10 gap-y-7 border-b border-default pb-8 sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(20rem,1fr)_auto_auto] xl:items-end">
          <div class="flex min-w-0 items-center gap-4 sm:col-span-2 xl:col-span-1">
            <KeySeal v-if="multisig" :address="multisig.publicKey" :size="64" />
            <USkeleton v-else class="size-16 rounded-full" />
            <div class="min-w-0 space-y-1.5">
              <h1 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
                {{ multisig?.labelled ? multisig.name : "Unnamed multisig" }}
              </h1>
              <AddressLabel
                v-if="multisig"
                :address="multisig.publicKey"
                :seal="0"
                copy
                link
              />
            </div>
          </div>

          <div class="min-w-0 xl:border-s xl:border-default xl:ps-10">
            <USkeleton v-if="balancesLoading && !allTokens.length" class="h-8 w-52 sm:h-9" />
            <p v-else class="text-2xl font-semibold figures sm:text-3xl" :class="accountsLoading ? 'text-muted' : 'text-highlighted'">
              {{ total.headline }}
            </p>
            <p class="mt-1.5 max-w-sm text-sm text-muted">
              {{ holdingsLine }}
            </p>
          </div>

          <div v-if="threshold" class="sm:border-s sm:border-default sm:ps-10">
            <p class="text-2xl font-semibold text-highlighted figures sm:text-3xl">
              {{ threshold }} of {{ voters }}
            </p>
            <div class="mt-2.5 flex items-center gap-3">
              <QuorumMeter
                :approved="0"
                :threshold="threshold"
                :voters="voters"
                bare
              />
              <span class="text-sm text-muted">approve a transaction</span>
            </div>
          </div>
        </section>

        <UAlert
          v-for="warning in warnings"
          :key="warning.code"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="warning.title"
          :description="warning.description"
        />

        <!-- The one loud section: what needs a signature. -->
        <section aria-labelledby="waiting-title" class="space-y-3">
          <div class="flex items-baseline justify-between gap-4">
            <h2 id="waiting-title" class="flex items-center gap-2.5 text-base font-semibold text-highlighted">
              Waiting for signatures
              <UBadge
                v-if="waitingCount"
                :label="String(waitingCount)"
                color="warning"
                variant="subtle"
                class="figures"
              />
            </h2>
            <UButton
              :to="links.transactions"
              label="All transactions"
              color="neutral"
              variant="link"
              size="sm"
            />
          </div>

          <USkeleton v-if="pendingStatus === 'pending' && !pending.length" class="h-16 w-full rounded-lg" />

          <div v-else-if="pendingStatus === 'error'" class="flex items-center justify-between gap-4 rounded-lg bg-default px-4 py-3 text-sm ring ring-default">
            <span class="text-muted">Couldn't load the open proposals.</span>
            <UButton
              label="Try again"
              color="neutral"
              variant="outline"
              size="xs"
              @click="refreshPending()"
            />
          </div>

          <p v-else-if="!pending.length" class="flex items-center gap-2.5 rounded-lg bg-default px-4 py-3.5 text-sm text-muted ring ring-default">
            <UIcon name="i-lucide-check" class="size-4 text-primary" />
            Nothing is waiting for a signature.
          </p>

          <ul v-else class="divide-y divide-default overflow-hidden rounded-lg bg-default ring ring-warning/40">
            <li v-for="p in shownPending" :key="p.index">
              <NuxtLink
                :to="links.transactions"
                class="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3.5 transition-colors hover:bg-elevated/60 sm:grid-cols-[2.75rem_minmax(0,1fr)_auto_7.5rem]"
              >
                <span class="figures text-sm text-muted">#{{ p.index }}</span>

                <div class="min-w-0 space-y-1">
                  <!-- Never truncated: this is what the members are asked to sign. -->
                  <p class="flex min-w-0 items-start gap-2 text-sm font-medium text-highlighted">
                    <UIcon :name="p.summary.icon" class="mt-0.5 size-4 shrink-0 text-toned" />
                    <span class="min-w-0">
                      {{ p.summary.action }}<template v-if="p.summary.unit">
                        <span v-if="p.summary.amount" class="figures ms-[0.3em]">{{ p.summary.amount }}</span> {{ p.summary.unit }}
                        <span v-if="p.summary.caveat" class="font-normal text-muted">({{ p.summary.caveat }})</span>
                      </template>
                    </span>
                    <UBadge
                      v-if="p.summary.fromNote"
                      label="amount from note"
                      color="neutral"
                      variant="outline"
                      size="sm"
                    />
                  </p>
                  <p v-if="p.summary.to" class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
                    <span class="whitespace-nowrap">to{{ p.summary.toTokenAccount ? " token account" : "" }}</span>
                    <AddressLabel :address="p.summary.to" :seal="16" />
                  </p>
                  <p v-if="p.memo" class="truncate text-xs text-muted" :title="p.memo">
                    “{{ p.memo }}”
                  </p>
                  <p v-if="p.lockedUntil" class="flex items-center gap-1.5 text-xs text-muted">
                    <UIcon name="i-lucide-hourglass" class="size-3.5" />
                    Can be executed <NuxtTime :datetime="p.lockedUntil" relative />
                  </p>
                </div>

                <QuorumMeter
                  class="col-start-2 row-start-2 sm:col-start-auto sm:row-start-auto"
                  :approved="p.approved"
                  :rejected="p.rejected"
                  :threshold="threshold"
                  :voters="voters"
                />
                <div class="col-start-3 row-start-1 justify-self-end sm:col-start-auto sm:row-start-auto sm:justify-self-start">
                  <ProposalStatus :status="p.status" />
                </div>
              </NuxtLink>
            </li>
            <li v-if="morePending > 0">
              <NuxtLink :to="links.transactions" class="flex items-center gap-2 px-4 py-2.5 text-sm text-muted transition-colors hover:bg-elevated/60 hover:text-highlighted">
                <span class="figures">{{ morePending }}</span> more in Transactions
              </NuxtLink>
            </li>
          </ul>
        </section>

        <div class="grid gap-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <section aria-labelledby="accounts-title" class="space-y-3">
            <div class="flex items-baseline justify-between gap-4">
              <h2 id="accounts-title" class="text-base font-semibold text-highlighted">
                Accounts
              </h2>
              <UButton
                :to="links.treasury"
                label="Open treasury"
                color="neutral"
                variant="link"
                size="sm"
              />
            </div>

            <!-- One grid for all rows (rows are subgrids), so the bars and figures line up. -->
            <ul class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 divide-y divide-default overflow-hidden rounded-lg bg-default ring ring-default sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
              <li v-for="account in accounts" :key="account.address" class="col-span-full grid grid-cols-subgrid">
                <NuxtLink
                  :to="account.to"
                  class="col-span-full grid grid-cols-subgrid items-center px-4 py-3 transition-colors hover:bg-elevated/60"
                >
                  <div class="flex min-w-0 items-center gap-3">
                    <KeySeal :address="account.address" :size="28" />
                    <div class="min-w-0">
                      <p class="text-sm font-medium break-words text-highlighted sm:truncate">
                        {{ account.name }}
                      </p>
                      <AddressLabel :address="account.address" :seal="0" />
                    </div>
                  </div>

                  <div
                    class="hidden items-center gap-2.5 sm:flex"
                    :title="account.share === null ? undefined : shareBasis === 'usd' ? 'Share of the value held' : 'Share of the SOL held'"
                  >
                    <template v-if="account.share !== null">
                      <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-accented">
                        <span class="block h-full rounded-full bg-primary" :style="{ width: `${Math.max(account.share * 100, 1.5)}%` }" />
                      </span>
                      <span class="figures w-9 text-end text-xs text-muted">{{ percent(account.share) }}</span>
                    </template>
                  </div>

                  <div class="text-end">
                    <USkeleton v-if="account.loading" class="ms-auto h-4 w-24" />
                    <span v-else-if="account.failed" class="text-sm text-error">Couldn't load</span>
                    <template v-else>
                      <p class="figures text-sm whitespace-nowrap text-highlighted">
                        {{ account.headline }}
                      </p>
                      <p v-if="account.detail" class="text-xs whitespace-nowrap text-muted">
                        {{ account.detail }}
                      </p>
                    </template>
                  </div>
                </NuxtLink>
              </li>
            </ul>
          </section>

          <section aria-labelledby="rules-title" class="space-y-3">
            <h2 id="rules-title" class="text-base font-semibold text-highlighted">
              Rules
            </h2>
            <dl class="divide-y divide-default rounded-lg bg-default text-sm ring ring-default">
              <div class="space-y-1 px-4 py-3">
                <dt class="text-muted">
                  To approve
                </dt>
                <dd class="text-highlighted">
                  <span class="figures">{{ threshold }}</span> of <span class="figures">{{ voters }}</span> voting members
                </dd>
              </div>
              <div class="space-y-1 px-4 py-3">
                <dt class="text-muted">
                  After approval
                </dt>
                <dd class="text-highlighted">
                  {{ timeLock > 0 ? `Waits ${durationText(timeLock)} before it can run` : "Can run straight away" }}
                </dd>
              </div>
              <div class="space-y-1.5 px-4 py-3">
                <dt class="text-muted">
                  To change members or rules
                </dt>
                <dd v-if="!multisig" class="text-muted">
                  …
                </dd>
                <dd v-else-if="multisig.autonomous" class="text-highlighted">
                  A vote of the members
                </dd>
                <dd v-else class="space-y-1.5">
                  <p class="flex items-center gap-1.5 font-medium text-warning">
                    <UIcon name="i-lucide-key-round" class="size-4" />
                    One key, without a vote
                  </p>
                  <AddressLabel
                    :address="multisig.configAuthority"
                    :seal="18"
                    copy
                    link
                  />
                </dd>
              </div>
              <div v-if="multisig" class="space-y-1 px-4 py-3">
                <dt class="text-muted">
                  Proposals so far
                </dt>
                <dd class="figures text-highlighted">
                  {{ multisig.transactionIndex }}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
