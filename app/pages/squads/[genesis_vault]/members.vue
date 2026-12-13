<script setup lang="ts">
import type * as multisig from "@sqds/multisig";
import WalletConnectButton from "~/components/WalletConnectButton.vue";
import type { IMultisig, IMember } from "~/types/squads";

defineRouteRules({
  ssr: false
});

const route = useRoute();
const { network } = useConnection();

const genesisVault = computed(() => route.params.genesis_vault as string);

const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));
const { data: __multisig } = await useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value);

const ONCHAIN_MULTISIG_QUERY_KEY = computed(() => keys.onchainMultisig(__multisig.value!.id, network.value));
const { data: onchainMultisig } = useNuxtData<multisig.generated.Multisig>(ONCHAIN_MULTISIG_QUERY_KEY.value);

const members = computed<IMember[]>(() => {
  if (!onchainMultisig.value?.members) return [];
  return onchainMultisig.value.members.map(member => ({
    mask: member.permissions.mask,
    public_key: member.key.toBase58(),
    roles: memberToRoles(member)
  }));
});

const { walletAddress } = useWalletConnection();
const warnings = computed(() => multisigWarnings(__multisig.value));

const voters = computed(() => members.value.filter(x => x.mask & 2).length);
const threshold = computed(() => onchainMultisig.value?.threshold ?? 0);
const configAuthority = computed(() => (__multisig.value && !__multisig.value.autonomous ? __multisig.value.configAuthority : null));

// The threshold counts votes, so only members who can vote make up the pool.
const summary = computed(() => {
  const m = onchainMultisig.value;
  if (!m || !members.value.length) return "";
  const voters = members.value.filter(x => x.mask & 2).length;
  const lock = m.timeLock > 0 ? ` An approved transaction then waits ${durationText(m.timeLock)} before anyone can execute it.` : "";
  return `Any ${m.threshold} of the ${voters} members who can vote must approve a transaction.${lock}`;
});
</script>

<template>
  <UDashboardPanel id="members">
    <template #header>
      <UDashboardNavbar title="Members" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <WalletConnectButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-4xl space-y-6">
        <header v-if="threshold" class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div class="space-y-1.5">
            <p class="text-3xl font-semibold text-highlighted figures">
              {{ threshold }} of {{ voters }}
            </p>
            <p class="max-w-prose text-sm text-muted">
              {{ summary }}
            </p>
          </div>
          <QuorumMeter
            :approved="0"
            :threshold="threshold"
            :voters="voters"
            bare
          />
        </header>

        <UAlert
          v-for="warning in warnings"
          :key="warning.code"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="warning.title"
          :description="warning.description"
        />

        <ul class="divide-y divide-default rounded-lg ring ring-default bg-default">
          <MultisigMemberCard
            v-for="member in members"
            :key="`member-${member.public_key}`"
            :member="member"
            :you="member.public_key === walletAddress"
            :config-authority="member.public_key === configAuthority"
          />
        </ul>

        <p class="max-w-prose text-sm text-muted">
          {{ __multisig?.autonomous
            ? "This app can't propose member or threshold changes yet. Propose them with the Squads CLI: they then show here under Transactions as Settings, for the members to vote on and execute."
            : "Member and threshold changes are made by the config authority directly, without a proposal, so they don't show up as transactions." }}
        </p>
      </div>
    </template>
  </UDashboardPanel>
</template>
