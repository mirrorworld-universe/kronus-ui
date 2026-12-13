<script setup lang="ts">
import { h, resolveComponent } from "vue";
import type { TableColumn } from "@nuxt/ui";
import { useRefresh } from "~/composables/queries/useRefresh";
import { describeValue } from "~/utils/token-balances";
import type { FormattedTokenBalanceWithPrice } from "~/utils/token-balances";
import type { IVault, IMultisig } from "~/types/squads";

const UButton = resolveComponent("UButton");

// const { connection } = useConnection();
// const solanaConnection = computed(() => connection.value as Connection);

type TransformedToken = {
  name: string;
  symbol: string;
  balance: string;
  mint: string;
  image?: string | null;
  uiAmount: number;
  tokenAccount: string;
  tokenValue: number;
  /** False when no price is known: the value is unknown, not $0. */
  priced: boolean;
  weight: number;
};

const route = useRoute();

const vaultAccount = computed(() => route.params.account as string);
const genesisVault = computed(() => route.params.genesis_vault as string);
const { network } = useConnection();
const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));
const VAULT_BALANCE_QUERY_KEY = computed(() => keys.tokenBalances(vaultAccount.value, network.value));
const { data: multisig } = await useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value);
const multisigAddress = computed(() => multisig.value!.id);

const VAULTS_QUERY_KEY = computed(() => keys.vaults(multisigAddress.value, network.value));

const { data: vaults } = useNuxtData<IVault[]>(VAULTS_QUERY_KEY.value);
const { data } = useNuxtData<FormattedTokenBalanceWithPrice[]>(VAULT_BALANCE_QUERY_KEY.value);
const { refresh, pending } = useRefresh(VAULT_BALANCE_QUERY_KEY);

const tokens = computed<TransformedToken[]>(() => calculateWeights((data.value || []).map(token => ({
  name: token.name,
  symbol: token.symbol,
  balance: token.amount,
  mint: token.mint,
  uiAmount: token.uiAmount,
  tokenAccount: token.address,
  image: token.metadata?.image,
  tokenValue: token.tokenValue,
  priced: token.priced,
})), "tokenValue"));
// Shares of the account's value mean something only when every token held has a price.
const weightsKnown = computed(() => tokens.value.every(t => t.priced || t.uiAmount <= 0)
  && tokens.value.some(t => t.tokenValue > 0));

const currentVault = computed(() => (vaults.value || []).find(v => v.publicKey === vaultAccount.value));

const toast = useToast();

function handleClickSendToken(token: TransformedToken) {
  emitter.emit("send:open", {
    vaultAccount: vaultAccount.value,
    tokenSymbol: token.symbol
  });
}

// Receiving needs nothing on chain: anyone can send to this account's address.
async function handleClickReceiveToken(token: TransformedToken) {
  try {
    await navigator.clipboard.writeText(vaultAccount.value);
    toast.add({
      title: "Account address copied",
      description: `Send ${token.symbol} to ${truncateMiddle(vaultAccount.value)} from any wallet. After pasting, check the whole address, not just its ends.`,
      icon: "i-lucide-copy",
      color: "success",
    });
  } catch {
    toast.add({ title: "Couldn't copy the address", description: vaultAccount.value, color: "error" });
  }
}

const UAvatar = resolveComponent("UAvatar");
const AddressLabel = resolveComponent("AddressLabel");

const total = computed(() => describeValue(data.value ?? []));
const percent = (share: number) => share >= 0.995 ? "100%" : share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`;

// Tokens without metadata come back as "UNKNOWN"; say it in words, on screen and to screen readers.
const tokenName = (symbol: string) => symbol === "UNKNOWN" ? "Unknown token" : symbol;

const columns: TableColumn<TransformedToken>[] = [
  {
    accessorKey: "symbol",
    header: "Token",
    cell: ({ row }) => h("div", { class: "flex items-center gap-3" }, [
      h(UAvatar, {
        src: row.original.symbol === "SOL" ? "/sol.png" : row.original.image ?? undefined,
        alt: row.original.symbol,
        size: "sm",
      }),
      h("div", { class: "min-w-0 space-y-0.5" }, [
        h("p", { class: "font-medium text-highlighted" }, tokenName(row.original.symbol)),
        h("p", { class: "flex items-center gap-1.5 text-xs text-muted" }, [
          "mint",
          h(AddressLabel, { address: row.original.mint, seal: 0, link: true }),
        ]),
      ]),
    ]),
  },
  {
    accessorKey: "balance",
    header: () => h("span", { class: "block text-end" }, "Balance"),
    cell: ({ row }) => h("p", { class: "figures text-end text-highlighted" }, tokenAmountFormatter.format(row.original.uiAmount)),
  },
  {
    accessorKey: "value",
    header: () => h("span", { class: "block text-end" }, "Value"),
    cell: ({ row }) => row.original.priced
      ? h("p", { class: "figures text-end" }, usdAmountFormatter.format(row.original.tokenValue))
      : h("p", { class: "text-end text-dimmed", title: "No price available for this token" }, "—"),
  },
  {
    accessorKey: "weight",
    header: "Share",
    meta: { class: { th: "w-48" } },
    cell: ({ row }) => {
      if (!weightsKnown.value) return h("span", { class: "text-dimmed", title: "Shown when every token held has a price" }, "—");
      const share = row.getValue("weight") as number;
      return h("div", { class: "flex items-center gap-3" }, [
        h("span", { class: "h-1.5 w-28 overflow-hidden rounded-full bg-accented" }, [
          h("span", { class: "block h-full rounded-full bg-primary", style: { width: `${Math.max(share * 100, share > 0 ? 1.5 : 0)}%` } }),
        ]),
        h("span", { class: "figures w-10 text-end text-xs text-muted" }, percent(share)),
      ]);
    }
  },
  {
    id: "actions",
    header: () => h("span", { class: "sr-only" }, "Actions"),
    cell: ({ row }) => h("div", { class: "flex justify-end gap-2" }, [
      h(UButton, {
        "icon": "i-lucide-arrow-up-right",
        "label": "Send",
        "aria-label": `Propose sending ${tokenName(row.original.symbol)}`,
        "size": "sm",
        "color": "neutral",
        "variant": "outline",
        "onClick": () => handleClickSendToken(row.original)
      }),
      h(UButton, {
        "icon": "i-lucide-arrow-down-left",
        "label": "Receive",
        "aria-label": `Copy this account's address to receive ${tokenName(row.original.symbol)}`,
        "size": "sm",
        "color": "neutral",
        "variant": "ghost",
        "onClick": () => handleClickReceiveToken(row.original)
      }),
    ]),
  },
];
</script>

<template>
  <div class="space-y-6">
    <section class="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 border-b border-default pb-7">
      <div class="flex min-w-0 items-center gap-4">
        <KeySeal :address="vaultAccount" :size="52" />
        <div class="min-w-0 space-y-1.5">
          <h1 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
            {{ currentVault?.name ?? "Account" }}
          </h1>
          <AddressLabel
            :address="vaultAccount"
            format="full"
            :seal="0"
            copy
            link
          />
        </div>
      </div>
      <div class="flex items-end gap-3">
        <div class="sm:text-end">
          <p class="text-2xl font-semibold text-highlighted figures sm:text-3xl">
            {{ total.headline }}
          </p>
          <p v-if="total.detail" class="mt-1 text-sm text-muted">
            {{ total.detail }}
          </p>
        </div>
        <UTooltip text="Re-read balances">
          <UButton
            icon="i-lucide-refresh-cw"
            aria-label="Re-read balances"
            size="sm"
            color="neutral"
            variant="ghost"
            :loading="pending"
            @click="() => refresh()"
          />
        </UTooltip>
      </div>
    </section>

    <div v-if="pending && !tokens.length" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin text-muted" />
    </div>

    <div v-else-if="tokens.length === 0" class="rounded-lg bg-default px-4 py-10 text-center text-sm text-muted ring ring-default">
      This account holds no tokens yet. Copy its address above to fund it.
    </div>

    <UTable
      v-else
      :data="tokens"
      :columns="columns"
      class="rounded-lg bg-default ring ring-default"
    />
  </div>
</template>
