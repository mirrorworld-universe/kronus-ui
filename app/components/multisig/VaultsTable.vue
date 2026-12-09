<script setup lang="ts">
import { h, resolveComponent } from "vue";
import type { TableColumn } from "@nuxt/ui";
import * as multisig from "@sqds//multisig";
import { PublicKey } from "@solana/web3.js";
import type { IVault } from "@/types/squads";
import { useRefresh } from "~/composables/queries/useRefresh";
import { useVaultBalances } from "~/composables/queries/useVaultBalances";
import { keys } from "@/utils/state.keys";
import { kronusLabels } from "~/utils/backend";
import { SOL_MINT, describeValue } from "~/utils/token-balances";

const UButton = resolveComponent("UButton");
const NuxtLink = resolveComponent("NuxtLink");

const props = defineProps<{
  multisigAddress: string;
}>();

// const { connection } = useConnection();
// const solanaConnection = computed(() => connection.value as Connection);

type TransformedVault = {
  balance: number;
  name: string;
  address: string;
  vault_index: number;
  tokens: FormattedTokenBalanceWithPrice[];
  loading: boolean;
  failed: boolean;
  weight: number;
  vaultTokensValue: string;
};

const route = useRoute();
const genesisVault = computed(() => route.params.genesis_vault as string);
const { network } = useConnection();

const VAULTS_QUERY_KEY = computed(() => keys.vaults(props.multisigAddress, network.value));

const { data } = useNuxtData<IVault[]>(VAULTS_QUERY_KEY.value);

const { pending, refresh } = useRefresh(VAULTS_QUERY_KEY);

const vaults = computed(() => (data.value || []).map(vault => ({
  name: vault.name,
  address: vault.publicKey,
  vault_index: vault.vaultIndex,
  balance: 0,
})).sort((a, b) => a.vault_index - b.vault_index));

// ====== Vaults Token Balances ======
const { balances, loading: balancesLoading } = useVaultBalances(() => vaults.value.map(v => v.address));

const vaultsWithTokenBalances = computed(() => vaults.value.map((vault) => {
  const b = balances.value[vault.address];
  const vaultTokens = b?.tokens ?? [];
  const value = describeValue(vaultTokens);
  return {
    ...vault,
    tokens: vaultTokens,
    loading: b?.loading ?? true,
    failed: b?.failed ?? false,
    __rawValue: value.usd ?? 0,
    __complete: value.complete,
    vaultTokensValue: value.label,
  };
}));

const vaultsWithWeightedTokenBalances = computed(() => calculateWeights(vaultsWithTokenBalances.value, "__rawValue"));
// Shares of the total mean something only when every account's value is known.
const weightsKnown = computed(() => !balancesLoading.value
  && vaultsWithTokenBalances.value.every(v => v.__complete)
  && vaultsWithTokenBalances.value.some(v => v.__rawValue > 0));

// ====== Vaults Token Balances ======

const toast = useToast();

const UAvatar = resolveComponent("UAvatar");
const USkeleton = resolveComponent("USkeleton");
const KeySeal = resolveComponent("KeySeal");
const AddressLabel = resolveComponent("AddressLabel");

// Each account's part of the whole: by USD value when every value is known, otherwise by SOL held.
const solOf = (tokens: FormattedTokenBalanceWithPrice[]) => tokens.filter(t => t.mint === SOL_MINT).reduce((sum, t) => sum + t.uiAmount, 0);
const totalSol = computed(() => vaultsWithTokenBalances.value.reduce((sum, v) => sum + solOf(v.tokens), 0));
const shareBasis = computed(() => weightsKnown.value ? "usd" : !balancesLoading.value && totalSol.value > 0 ? "sol" : null);
function shareOf(row: TransformedVault) {
  if (shareBasis.value === "usd") return row.weight;
  if (shareBasis.value === "sol") return solOf(row.tokens) / totalSol.value;
  return null;
}
const percent = (share: number) => share >= 0.995 ? "100%" : share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`;

const columns = computed<TableColumn<TransformedVault>[]>(() => ([
  {
    accessorKey: "address",
    header: "Account",
    cell: ({ row }) => h("div", { class: "flex items-center gap-3" }, [
      h(KeySeal, { address: row.original.address, size: 28 }),
      h("div", { class: "min-w-0 space-y-0.5" }, [
        h(NuxtLink, {
          class: "block font-medium text-highlighted hover:underline hover:decoration-dotted hover:underline-offset-3",
          to: `/squads/${genesisVault.value}/treasury/${row.original.address}?network=${network.value}`
        }, () => row.original.name),
        h(AddressLabel, { address: row.original.address, seal: 0, copy: true, link: true }),
      ]),
    ]),
  },
  {
    accessorKey: "vaultTokensValue",
    header: "Balance",
    cell: ({ row }) => {
      if (row.original.loading) return h(USkeleton, { class: "h-4 w-28" });
      if (row.original.failed) return h("span", { class: "text-error" }, "Couldn't load");
      const shown = row.original.tokens.slice(0, 3);
      return h("div", { class: "flex items-center gap-3" }, [
        h("span", { class: "figures text-highlighted" }, row.getValue("vaultTokensValue")),
        shown.length
          ? h("span", { class: "flex items-center ps-1" }, [
              ...shown.map(token => h(UAvatar, {
                class: "-ms-1 ring-2 ring-(--ui-bg)",
                size: "2xs",
                src: token.symbol === "SOL" ? "/sol.png" : token.metadata?.image ?? undefined,
                alt: token.symbol,
              })),
              row.original.tokens.length > 3
                ? h("span", { class: "figures ms-1.5 text-xs text-muted" }, `+${row.original.tokens.length - 3}`)
                : null,
            ])
          : null,
      ]);
    }
  },
  {
    id: "share",
    header: () => h("span", { title: shareBasis.value === "sol" ? "Share of the SOL held, as USD prices are missing" : undefined }, shareBasis.value === "sol" ? "Share of SOL" : "Share"),
    meta: { class: { th: "w-48" } },
    cell: ({ row }) => {
      const share = shareOf(row.original);
      if (share === null || Number.isNaN(share)) return h("span", { class: "text-dimmed" }, "—");
      return h("div", { class: "flex items-center gap-3" }, [
        h("span", { class: "h-1.5 w-28 overflow-hidden rounded-full bg-accented" }, [
          h("span", { class: "block h-full rounded-full bg-primary", style: { width: `${Math.max(share * 100, share > 0 ? 1.5 : 0)}%` } }),
        ]),
        h("span", { class: "figures w-10 text-end text-xs text-muted" }, percent(share)),
      ]);
    }
  },
]));
const newAccountName = ref("");
const isAddAccountModalOpen = ref(false);
const isPending = ref(false);
async function handleCreateAccount() {
  try {
    isPending.value = true;

    // Vault 0 always exists, even when the list is empty.
    const nextVaultIndex = Math.max(0, ...(vaults.value || []).map(v => v.vault_index)) + 1;

    const [nextVaultPublicKey] = multisig.getVaultPda({
      index: nextVaultIndex,
      multisigPda: new PublicKey(props.multisigAddress),
      programId: SQUADS_V4_PROGRAM_ID,
    });

    // Every vault index already exists on chain; adding an account means naming the next one. The
    // wallet signs a plain message (not a transaction), accepted from members only.
    await kronusLabels.setVaultLabel(network.value, props.multisigAddress, nextVaultIndex, newAccountName.value.trim());
    toast.add({
      title: "Account added",
      description: `${newAccountName.value.trim()} is account ${nextVaultIndex}: ${truncateMiddle(nextVaultPublicKey.toBase58())}`,
      color: "success"
    });
    newAccountName.value = "";
    isAddAccountModalOpen.value = false;
    await refresh();
  } catch (error: any) {
    // Keep the dialog and the name, so the member can retry (for example with another wallet).
    toast.add({
      title: "Couldn't add the account",
      description: error.message,
      color: "error"
    });
  } finally {
    isPending.value = false;
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted">
        Each account is a vault address this multisig signs for.
      </p>
      <div class="flex items-center gap-2">
        <UButton
          icon="i-lucide-refresh-cw"
          aria-label="Refresh accounts"
          size="sm"
          color="neutral"
          variant="ghost"
          :loading="pending"
          @click="() => refresh()"
        />
        <UModal
          v-model:open="isAddAccountModalOpen"
          title="Add an account"
          description="Gives this multisig its next vault address. Name it so members recognise it; the name is a signed note stored off chain."
          :ui="{ footer: 'justify-end' }"
        >
          <UButton
            icon="i-lucide-plus"
            label="Add account"
            size="sm"
            :loading="isPending"
          />

          <template #body>
            <UFormField label="Account name" required>
              <UInput v-model="newAccountName" placeholder="Operations" class="w-full" />
            </UFormField>
          </template>

          <template #footer>
            <UButton
              label="Cancel"
              color="neutral"
              variant="outline"
              @click="isAddAccountModalOpen = false"
            />
            <UButton
              label="Add account"
              :loading="isPending"
              :disabled="isPending || !newAccountName.trim()"
              @click="handleCreateAccount"
            />
          </template>
        </UModal>
      </div>
    </div>

    <div v-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin text-muted" />
    </div>

    <div v-else-if="vaultsWithTokenBalances.length === 0" class="rounded-lg bg-default px-4 py-10 text-center text-sm text-muted ring ring-default">
      No accounts found for this multisig.
    </div>

    <UTable
      v-else
      :data="vaultsWithWeightedTokenBalances"
      :columns="columns"
      class="rounded-lg bg-default ring ring-default"
    />
  </div>
</template>
