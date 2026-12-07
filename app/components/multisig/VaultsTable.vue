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
import { describeValue } from "~/utils/token-balances";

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

function truncateMiddle(input: string) {
  return `${input.slice(0, 4)}...${input.slice(
    -4
  )}`;
}

const toast = useToast();

const copyToClipboard = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.add({
      title: "Copied!",
      icon: "i-lucide-circle-check",
      color: "success",
    });
  } catch (err) {
    console.error("Failed to copy to clipboard:", err);
  }
};

const UAvatar = resolveComponent("UAvatar");
const USkeleton = resolveComponent("USkeleton");
const UProgress = resolveComponent("UProgress");
const UIcon = resolveComponent("UIcon");

const columns = computed<TableColumn<TransformedVault>[]>(() => ([
  {
    accessorKey: "address",
    header: "Account",
    cell: ({ row }) => {
      return h("span", {
        class: "flex flex-col gap-1",
      }, [
        h(NuxtLink, { class: "font-medium text-highlighted", to: `/squads/${genesisVault.value}/treasury/${row.getValue("address")}?network=${network.value}` }, () => row.original.name),
        h("div", { class: "flex justify-start items-center gap-2 text-xs" }, [
          h("a", {
            href: createSolanaExplorerUrl(row.getValue("address")),
            target: "_blank",
            class: "font-mono text-muted transition-colors hover:text-highlighted flex items-center gap-1"
          }, [
            truncateMiddle(row.getValue("address")),
            h(UIcon, { name: "i-lucide-arrow-up-right" })
          ]),
          h(UButton, {
            icon: "i-lucide-copy", size: "xs", color: "neutral", variant: "ghost",
            onClick: () => copyToClipboard(row.getValue("address")),
            class: "text-(--ui-muted) hover:text-(--ui-text)"
          })
        ])
      ]);
    }
  },
  {
    accessorKey: "vaultTokensValue",
    header: "Balance",
    cell: ({ row }) => {
      if (row.original.loading) return h(USkeleton, { class: "h-4 w-28" });
      if (row.original.failed) return h("span", { class: "text-sm text-error" }, "Couldn't load");
      return h("div", {
        class: "flex flex-col gap-1"
      }, [
        h("div", {
          class: "flex items-center justify-start gap-3"
        }, [
          h("div", { class: "text-(--ui-text)" }, row.getValue("vaultTokensValue")),
          h("div", { class: "flex items-center" }, [
            // First 3 tokens
            ...row.original.tokens.slice(0, 3).map(token => h(UAvatar, {
              class: "-ml-1",
              size: "2xs",
              src: token.symbol === "SOL" ? "/sol.png" : token.metadata?.image,
              alt: token.symbol,
            })),
            // +X indicator if there are more tokens
            row.original.tokens.length > 3 && h("div", {
              class: "-ml-1 text-[10px] text-neutral-500 bg-neutral-100 rounded-full roun h-5 w-5 flex justify-center items-center"
            }, `+${row.original.tokens.length - 3}`)
          ])
        ])
      ]);
    }
  },
  // {
  //   accessorKey: "tokens",
  //   header: "Tokens",
  //   cell: ({ row }) => h(UAvatarGroup, { max: 4, size: "2xs" }, () => row.original.tokens.map(token => h(UAvatar, {
  //     class: "-ml-1",
  //     src: token.symbol === "SOL" ? "/sol.png" : token.metadata?.image,
  //     alt: token.symbol,
  //   })))
  // },
  {
    accessorKey: "weight",
    header: "Weight",
    cell: ({ row }) => {
      if (!weightsKnown.value) return h("div", { class: "text-sm text-(--ui-text-muted)" }, "—");
      return h("div", {
        class: "flex flex-col gap-1"
      }, [
        h("div", { class: "text-sm" }, percentageFormatter.format(row.getValue("weight"))),
        h(UProgress, {
          size: "sm",
          color: "neutral",
          modelValue: row.getValue("weight") as number * 100
        })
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
      description: `Account ${nextVaultIndex} added: ${truncateMiddle(nextVaultPublicKey.toBase58())}`,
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
    <div class="flex justify-between items-center">
      <div class="flex justify-start items-center gap-3">
        <h2 class="text-xl font-semibold">
          Vaults
        </h2>

        <UButton
          icon="i-lucide-refresh-cw"
          aria-label="Refresh accounts"
          size="xs"
          color="neutral"
          variant="ghost"
          :loading="pending"
          @click="() => refresh()"
        />
      </div>

      <UModal
        v-model:open="isAddAccountModalOpen"
        title="Add Account"
        description="Add a new vault account to your multisig"
        :ui="{ footer: 'justify-end' }"
      >
        <UButton leading-icon="i-lucide-plus" :loading="isPending">
          Add Account
        </UButton>

        <template #body>
          <UFormField label="Account name" required>
            <UInput v-model="newAccountName" placeholder="Enter account name" />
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
            label="Finish"
            color="neutral"
            :loading="isPending"
            :disabled="isPending || !newAccountName.trim()"
            @click="handleCreateAccount"
          />
        </template>
      </UModal>
    </div>

    <!-- <UCard v-if="error" color="red" class="mb-4">
      {{ error }}
    </UCard> -->

    <div v-if="pending" class="flex justify-center py-8">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
    </div>

    <div v-else-if="vaultsWithTokenBalances.length === 0" class="text-center py-8 text-muted">
      No vaults found for this multisig
    </div>

    <UTable
      v-else
      :data="vaultsWithWeightedTokenBalances"
      :columns="columns"
      class="flex-1"
    />
  </div>
</template>
