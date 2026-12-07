<script setup lang="ts">
import type { TableColumn } from "@nuxt/ui";
import type { UnwrapRef } from "vue";
import ApproveButton from "./actions/ApproveButton.vue";
import RejectButton from "./actions/RejectButton.vue";
import ExecuteButton from "./actions/ExecuteButton.vue";
import TransactionDetails from "./TransactionDetails.vue";
import { NuxtLink } from "#components";
import { useRefresh } from "~/composables/queries/useRefresh";
import type { useTransactions } from "~/composables/queries/useTransactions";
import { kronusApi } from "~/utils/backend";
import { TransactionType, TransferAssetType } from "~/utils/schemas";

/** One of useTransactions' parsedTransactions: the chain accounts plus the backend's decoded view. */
type TransformedTransaction = UnwrapRef<Awaited<ReturnType<typeof useTransactions>>["parsedTransactions"]>[number];
type TransactionRow = TransformedTransaction & { stale: boolean; status: string };

const props = defineProps<{
  multisigPda: string;
  transactions: TransformedTransaction[];
  transactionsQueryKey: string;
}>();

const UButton = resolveComponent("UButton");

const { network } = useConnection();

const data = computed<TransactionRow[]>(() => props.transactions.map((transaction) => {
  const stale = transaction.__stale ?? false;
  return {
    ...transaction,
    stale,
    status: stale ? "Stale" : transaction.proposal?.status.__kind ?? transaction.__status ?? "None"
  };
}));

const TRANSACTIONS_PAGE_QUERY_KEY = computed(() => props.transactionsQueryKey);
const { pending, refresh } = useRefresh(TRANSACTIONS_PAGE_QUERY_KEY);

/** Has the backend re-read these transactions from chain, then reloads the page's rows. */
async function refreshFromChain() {
  pending.value = true;
  try {
    await kronusApi.refresh(network.value, props.multisigPda, props.transactions.map(t => Number(t.index)));
  } finally {
    await refresh();
  }
}

const route = useRoute();
const pageParam = computed(() => route.query.page as string);
const page = computed(() => {
  let _page = pageParam.value ? parseInt(pageParam.value, 10) : 1;
  if (_page < 1) {
    _page = 1;
  }
  return _page;
});

watch(page, (newVal, oldVal) => {
  if (newVal !== oldVal) {
    refresh();
  }
});

const assistant = useAssistant();
const UBadge = resolveComponent("UBadge");
const UAvatar = resolveComponent("UAvatar");
// 'Rejected', 'Approved', 'Executing', 'Executed', 'Cancelled'
const statusToColor = (status: string) => {
  switch (status) {
    case "Active":
      return "info";
    case "Stale":
      return "neutral";
    case "Approved":
      return "warning";
    case "Executed":
      return "success";
    case "Rejected":
      return "error";
    default:
      return "neutral";
  }
};

function getVaultTransactionToken(transaction: TransformedTransaction, assetTransferType: TransferAssetType) {
  const isSOL = assetTransferType === TransferAssetType.SOL;

  const vaultAccount = transaction.__backend.transaction?.vaultAddress;
  if (!vaultAccount) return undefined;

  const { data: vaultBalanceQuery } = useNuxtData<FormattedTokenBalanceWithPrice[]>(keys.tokenBalances(vaultAccount, network.value));
  if (vaultBalanceQuery.value) {
    return isSOL ? vaultBalanceQuery.value.find(token => token.symbol === "SOL") : vaultBalanceQuery.value.find(token => token.mint === transaction.__metadata.tokenMint);
  }
}

/**
 * Amount of a send. A plain token `transfer` carries no mint or decimals, so for those the source
 * token account is matched against the vault's balances (read from the RPC, not the backend).
 */
function sendAmount(transaction: TransformedTransaction): { amount?: number; fromNote: boolean } {
  const m = transaction.__metadata;
  if (m.assetType !== TransferAssetType.SPL || (m.amount !== undefined && !m.fromNote) || !m.raw || !m.from) {
    return { amount: m.amount, fromNote: !!m.fromNote };
  }
  const vault = transaction.__backend.transaction?.vaultAddress;
  const balances = vault ? useNuxtData<FormattedTokenBalanceWithPrice[]>(keys.tokenBalances(vault, network.value)).data.value : null;
  const token = balances?.find(b => b.address === m.from);
  if (token) return { amount: Number(m.raw) / 10 ** token.decimals, fromNote: false };
  return { amount: m.amount, fromNote: m.amount !== undefined };
}

const columns: TableColumn<TransactionRow>[] = [
  {
    accessorKey: "transaction",
    header: undefined,
    cell: ({ row }) => String(row.original.index)
  },
  {
    accessorKey: "metadata",
    header: undefined,
    cell: ({ row }) => {
      const type = row.original.__metadata.type;
      const isSendTransaction = type === TransactionType.Send;
      const isSettings = type === TransactionType.Settings;
      return h("div", {
        class: "flex justify-start items-center gap-4"
      }, [
        h(UButton, {
          icon: isSendTransaction ? "i-lucide-arrow-up-right" : isSettings ? "i-lucide-settings" : "i-lucide-code",
          variant: "soft",
          size: "sm",
          color: isSendTransaction ? "success" : isSettings ? "warning" : "neutral",
        }),
        h("span", {

        }, row.original.__metadata.type)
      ]);
    }
  },
  {
    accessorKey: "transactionPda",
    header: "Detail",
    cell: ({ row }) => {
      const isSendTransaction = row.original.__metadata.type === TransactionType.Send;
      const isSOL = row.original.__metadata.assetType === TransferAssetType.SOL;

      return h("div", {
        class: "flex justify-start items-center gap-2"
      }, isSendTransaction
        ? [
            h(UAvatar, {
              src: isSOL ? "/sol.png" : getVaultTransactionToken(row.original, row.original.__metadata.assetType!)?.metadata?.image,
              variant: "soft",
              size: "xs",
              color: isSendTransaction ? "success" : "neutral",
            }),
            // Read from the transaction's message; "(note)" marks a value taken from the proposer's note.
            (amount => h("span", {
              title: amount.fromNote
                ? "From the proposer's note, not read from chain"
                : amount.amount === undefined ? "Plain token transfer: amount unknown until the vault's balances load" : undefined
            }, [
              amount.amount === undefined ? "?" : tokenAmountFormatter.format(amount.amount),
              amount.fromNote ? " (note)" : ""
            ]))(sendAmount(row.original))
          ]
        : []);
    }
  },
  {
    accessorKey: "proposalPda",
    header: "Proposal",
    cell: ({ row }) => {
      return h(NuxtLink, {
        to: createSolanaExplorerUrl(row.getValue("proposalPda")),
        target: "_blank",
        class: "flex justify-start items-center gap-2 underline decoration-dotted transition-colors underline-offset-3 hover:text-primary",
      }, () => [
        h("pre", truncateMiddle(row.getValue("proposalPda")))
      ]);
    }
  },

  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => h(UBadge, {
      class: "rounded-full",
      variant: "subtle",
      color: statusToColor(row.getValue("status"))
    }, () => row.getValue("status") === "Approved" ? "Ready" : row.getValue("status"))
  },
  {
    accessorKey: "actions",
    header: "Actions",
    cell: ({ row }) => {
      const proposalStatus = row.original.proposal?.status.__kind ?? row.original.__status;
      // Closed accounts (and final statuses we only know from history) can't be acted on.
      if (!row.original.proposal && proposalStatus !== "None") {
        return h("span", { class: "text-xs text-(--ui-text-muted)" }, "—");
      }
      const common = {
        proposal: row.original.proposal,
        multisigPda: props.multisigPda,
        transactionIndex: Number(row.original.index),
        proposalStatus,
        backend: row.original.__backend,
        transactionsPageQuery: props.transactionsQueryKey,
        class: "cursor-pointer"
      };
      return h("div", {
        class: "flex justify-start items-center gap-3",
      },
      [
        h(ApproveButton, { color: "neutral", variant: "solid", ...common }),
        h(RejectButton, { color: "neutral", variant: "soft", ...common }),
        h(ExecuteButton, { color: proposalStatus === "Approved" ? "success" : "neutral", variant: "ghost", ...common }),
      ]);
    }
  },
  {
    id: "expand",
    cell: ({ row }) =>
      h("div", { class: "flex items-center justify-end gap-1" }, [
        // Opens the read-only assistant with a question about this transaction.
        assistant.enabled.value && h(UButton, {
          "color": "neutral",
          "variant": "ghost",
          "icon": "i-lucide-sparkles",
          "square": true,
          "aria-label": `Explain transaction #${String(row.original.index)}`,
          "title": "Explain with the assistant",
          "class": "cursor-pointer",
          "onClick": () => assistant.ask(`Explain transaction #${String(row.original.index)}: what it does, who has voted, and anything I should check before voting.`)
        }),
        h(UButton, {
          "color": "neutral",
          "variant": "ghost",
          "icon": "i-lucide-chevron-down",
          "square": true,
          "aria-label": "Expand",
          "class": "cursor-pointer",
          "ui": {
            leadingIcon: [
              "transition-transform",
              row.getIsExpanded() ? "duration-200 rotate-180" : ""
            ]
          },
          "onClick": () => row.toggleExpanded()
        })
      ])
  },
];
</script>

<template>
  <div class="space-y-4">
    <div class="flex justify-between items-center">
      <div class="flex justify-start items-center gap-3">
        <h2 class="text-xl font-semibold">
          Transactions
        </h2>

        <UButton
          icon="i-lucide-refresh-cw"
          aria-label="Refresh from chain"
          size="xs"
          color="neutral"
          variant="ghost"
          :loading="pending"
          @click="refreshFromChain"
        />
      </div>
    </div>

    <!-- <div v-if="pending" class="flex justify-center py-8">
      <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
    </div> -->

    <div v-if="data.length === 0" class="text-center py-8 text-muted">
      No transactions found for this multisig
    </div>

    <UTable
      v-else
      :data="data"
      class="flex-1"
      :columns="columns"
    >
      <template #expanded="{ row }">
        <UCard variant="soft">
          <TransactionDetails :backend="row.original.__backend" :multisig-address="multisigPda" />
        </UCard>
      </template>
    </UTable>
  </div>
</template>
