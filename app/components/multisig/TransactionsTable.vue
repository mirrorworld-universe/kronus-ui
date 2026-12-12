<script setup lang="ts">
import type { TableColumn } from "@nuxt/ui";
import type { UnwrapRef } from "vue";
import ApproveButton from "./actions/ApproveButton.vue";
import RejectButton from "./actions/RejectButton.vue";
import ExecuteButton from "./actions/ExecuteButton.vue";
import TransactionDetails from "./TransactionDetails.vue";
import { useRefresh } from "~/composables/queries/useRefresh";
import type { useTransactions } from "~/composables/queries/useTransactions";
import { useVaultBalances } from "~/composables/queries/useVaultBalances";
import type { IMultisig } from "~/types/squads";
import { kronusApi } from "~/utils/backend";
import { summarizeTransaction } from "~/utils/transaction-summary";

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
const QuorumMeter = resolveComponent("QuorumMeter");
const ProposalStatus = resolveComponent("ProposalStatus");
const AddressLabel = resolveComponent("AddressLabel");
const UIcon = resolveComponent("UIcon");

// The quorum every row's votes are counted against.
const { data: multisigData } = useNuxtData<IMultisig>(keys.multisig(route.params.genesis_vault as string, network.value));
const threshold = computed(() => multisigData.value?.threshold ?? 0);
const voters = computed(() => multisigData.value?.voterCount ?? 0);

// The vaults' balances name the token of a plain SPL transfer, which carries no mint or decimals.
const vaultAddresses = computed(() => [...new Set(props.transactions.map(t => t.__backend.transaction?.vaultAddress).filter((v): v is string => !!v))]);
const { balances, loading: balancesLoading } = useVaultBalances(vaultAddresses);
const vaultTokens = computed(() => Object.values(balances.value).flatMap(b => b.tokens));

const columns: TableColumn<TransactionRow>[] = [
  {
    id: "index",
    header: "No.",
    meta: { class: { th: "w-16" } },
    cell: ({ row }) => h("span", { class: "figures text-muted" }, `#${String(row.original.index)}`),
  },
  {
    id: "what",
    header: "What",
    meta: { class: { td: "whitespace-normal" } },
    cell: ({ row }) => {
      const summary = summarizeTransaction(row.original.__metadata, vaultTokens.value, { loading: balancesLoading.value });
      const memo = row.original.__metadata.description;
      return h("div", { class: "min-w-56 max-w-md space-y-1" }, [
        h("p", { class: "flex items-center gap-2 font-medium text-highlighted" }, [
          h(UIcon, { name: summary.icon, class: "size-4 shrink-0 text-toned" }),
          h("span", {}, [
            summary.action,
            summary.amount ? h("span", { class: "figures ms-[0.3em]" }, summary.amount) : null,
            summary.unit ? ` ${summary.unit}` : null,
            summary.caveat ? h("span", { class: "font-normal text-muted" }, ` (${summary.caveat})`) : null,
          ]),
          summary.fromNote
            ? h(UBadge, { label: "amount from note", color: "neutral", variant: "outline", size: "sm", title: "From the proposer's note, not read from chain" })
            : null,
        ]),
        summary.to
          ? h("p", { class: "flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted" }, [
              h("span", { class: "whitespace-nowrap" }, `to${summary.toTokenAccount ? " token account" : ""}`),
              h(AddressLabel, { address: summary.to, seal: 16 }),
            ])
          : null,
        memo ? h("p", { class: "truncate text-xs text-muted", title: memo }, `“${memo}”`) : null,
      ]);
    }
  },
  {
    id: "votes",
    header: "Votes",
    cell: ({ row }) => {
      const parsed = row.original.__parsed;
      if (!threshold.value || (!row.original.proposal && !row.original.__backend.proposal)) return h("span", { class: "text-dimmed" }, "—");
      return h(QuorumMeter, { approved: parsed.approvals, rejected: parsed.rejections, threshold: threshold.value, voters: voters.value });
    }
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => h(ProposalStatus, { status: row.original.status })
  },
  {
    id: "actions",
    header: () => h("span", { class: "sr-only" }, "Actions"),
    cell: ({ row }) => {
      const proposalStatus = row.original.proposal?.status.__kind ?? row.original.__status;
      // Closed accounts (and final statuses we only know from history) can't be acted on.
      if (row.original.stale || (!row.original.proposal && proposalStatus !== "None")) return null;
      const common = {
        proposal: row.original.proposal,
        multisigPda: props.multisigPda,
        transactionIndex: Number(row.original.index),
        proposalStatus,
        backend: row.original.__backend,
        transactionsPageQuery: props.transactionsQueryKey,
        size: "sm",
      };
      if (proposalStatus === "Approved" || proposalStatus === "Executing") {
        return h("div", { class: "flex justify-end" }, [h(ExecuteButton, { color: "primary", variant: "solid", ...common })]);
      }
      if (["None", "Draft", "Active"].includes(proposalStatus)) {
        return h("div", { class: "flex justify-end gap-2" }, [
          h(RejectButton, { color: "neutral", variant: "outline", ...common }),
          h(ApproveButton, { color: "primary", variant: "solid", ...common }),
        ]);
      }
      return null;
    }
  },
  {
    id: "expand",
    meta: { class: { th: "w-20" } },
    cell: ({ row }) =>
      h("div", { class: "flex items-center justify-end gap-1" }, [
        // Opens the read-only assistant with a question about this transaction.
        assistant.enabled.value && h(UButton, {
          "color": "neutral",
          "variant": "ghost",
          "size": "sm",
          "icon": "i-lucide-sparkles",
          "square": true,
          "aria-label": `Explain transaction #${String(row.original.index)}`,
          "title": "Explain with the assistant",
          "onClick": () => assistant.ask(`Explain transaction #${String(row.original.index)}: what it does, who has voted, and anything I should check before voting.`)
        }),
        h(UButton, {
          "color": "neutral",
          "variant": "ghost",
          "size": "sm",
          "icon": "i-lucide-chevron-down",
          "square": true,
          "aria-label": row.getIsExpanded() ? "Hide details" : "Show details",
          "aria-expanded": row.getIsExpanded(),
          "ui": {
            leadingIcon: [
              "transition-transform duration-200",
              row.getIsExpanded() ? "rotate-180" : ""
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
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted">
        Newest first. Votes and status as last read from chain.
      </p>
      <UButton
        icon="i-lucide-refresh-cw"
        label="Re-read from chain"
        size="sm"
        color="neutral"
        variant="outline"
        :loading="pending"
        @click="refreshFromChain"
      />
    </div>

    <div v-if="data.length === 0" class="rounded-lg bg-default px-4 py-10 text-center text-sm text-muted ring ring-default">
      No transactions yet. Proposals made with this multisig show up here.
    </div>

    <UTable
      v-else
      :data="data"
      :columns="columns"
      class="rounded-lg bg-default ring ring-default"
      :ui="{ tr: 'data-[expanded=true]:bg-elevated/40' }"
    >
      <template #expanded="{ row }">
        <div class="px-1 py-2">
          <TransactionDetails :backend="row.original.__backend" :multisig-address="multisigPda" />
        </div>
      </template>
    </UTable>
  </div>
</template>
