import type * as multisig from "@sqds/multisig";
import { useGenesisVault } from "./useGenesisVault";
import type { IMultisig } from "~/types/squads";
import { FINAL_STATUSES, fetchMultisigByVault, kronusApi, toTransactionQueryResult } from "~/utils/backend";
import { keys } from "~/utils/state.keys";

export const TRANSACTIONS_PER_PAGE = 24;

/**
 * One row: SDK-shaped `proposal`/`transaction` (null when closed), `__metadata` read from the message,
 * `__status` for rows without a live proposal, and `__backend`, the API's full record.
 */
export type TransactionQueryResult = ReturnType<typeof toTransactionQueryResult>;

function SerializableBigInt(val: bigint) {
  return Object.assign(BigInt(val), {
    toJSON() {
      return this.toString();
    },
  });
}

export async function useTransactions() {
  const { genesisVault } = await useGenesisVault();
  const route = useRoute();

  const { network } = useConnection();

  // The multisig as the backend sees it. The layout loads the same key; loading it here too makes a
  // direct visit to this page work.
  const MULTISIG_QUERY_KEY = computed(() => keys.multisig(genesisVault.value, network.value));
  if (!useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value).data.value) {
    await useAsyncData(MULTISIG_QUERY_KEY.value, () => fetchMultisigByVault(network.value, genesisVault.value));
  }
  const __multisig = computed(
    () => useNuxtData<IMultisig>(MULTISIG_QUERY_KEY.value).data.value
  );
  const multisigAddress = computed(() => __multisig.value?.id || "");

  // The on-chain account, once a page has loaded it, may be newer than the backend's copy.
  const ONCHAIN_MULTISIG_QUERY_KEY = computed(() =>
    keys.onchainMultisig(multisigAddress.value, network.value)
  );
  const { data: onchainMultisig } = useNuxtData<multisig.generated.Multisig>(
    ONCHAIN_MULTISIG_QUERY_KEY.value
  );

  const pageParam = computed(() => route.query.page as string);
  const page = computed(() => {
    let _page = pageParam.value ? parseInt(pageParam.value, 10) : 1;
    if (_page < 1) {
      _page = 1;
    }
    return _page;
  });

  const totalTransactions = computed(() => Math.max(
    Number(onchainMultisig.value?.transactionIndex ?? 0),
    __multisig.value?.transactionIndex ?? 0
  ));
  const staleTransactionIndex = computed(() => Math.max(
    Number(onchainMultisig.value?.staleTransactionIndex ?? 0),
    __multisig.value?.staleTransactionIndex ?? 0
  ));
  const totalPages = computed(() =>
    Math.ceil(totalTransactions.value / TRANSACTIONS_PER_PAGE)
  );

  const startIndex = computed(
    () => totalTransactions.value - (page.value - 1) * TRANSACTIONS_PER_PAGE
  );
  const endIndex = computed(() =>
    Math.max(startIndex.value - TRANSACTIONS_PER_PAGE + 1, 1)
  );

  const TRANSACTIONS_PAGE_QUERY_KEY = computed(() =>
    keys.transactions({
      startIndex: startIndex.value,
      endIndex: endIndex.value,
      programId: SQUADS_V4_PROGRAM_ID.toBase58(),
      multisigAddress: multisigAddress.value,
      page: page.value,
      network: network.value,
    })
  );

  // One backend call per page (it used to be two RPC calls per transaction).
  const { data: latestTransactions } = await useAsyncData(
    TRANSACTIONS_PAGE_QUERY_KEY.value,
    async () => {
      if (!multisigAddress.value || startIndex.value < 1) return [];
      try {
        const rows = await kronusApi.transactions(network.value, multisigAddress.value, {
          limit: TRANSACTIONS_PER_PAGE,
          before: startIndex.value + 1,
          full: true,
        });
        return rows
          .filter(t => t.index >= endIndex.value)
          .map(t => toTransactionQueryResult(multisigAddress.value, t));
      } catch (error) {
        console.error("Failed to load transactions", error);
        return undefined;
      }
    }
  );

  const cachedlatestTransactions = computed(
    () =>
      useNuxtData<TransactionQueryResult[]>(
        TRANSACTIONS_PAGE_QUERY_KEY.value
      ).data.value
  );

  const transactions = computed(() =>
    (cachedlatestTransactions.value || latestTransactions.value || []).map(
      (transaction) => {
        const status = transaction.proposal?.status.__kind ?? transaction.__status;
        // Stale only blocks voting. An approved vault transaction stays executable when stale, so it
        // keeps showing as ready; an approved config transaction can't execute once stale.
        const executableAnyway = status === "Approved" && transaction.__backend.kind === "vault";
        return {
          ...transaction,
          proposal: transaction.proposal,
          transactionPda: transaction.transactionPda[0].toBase58(),
          proposalPda: transaction.proposalPda[0].toBase58(),
          index: SerializableBigInt(transaction.index),
          __stale: Number(transaction.index) <= staleTransactionIndex.value
            && !FINAL_STATUSES.has(status) && status !== "Closed" && !executableAnyway,
        };
      }
    )
  );

  const parsedTransactions = computed(() =>
    transactions.value.map(transaction => ({
      ...transaction,
      __parsed: classifyAndExtractTransaction(transaction),
    }))
  );

  function goToPage(page: number) {
    return {
      query: {
        page,
      },
    };
  }

  return {
    page,
    goToPage,
    transactions,
    totalTransactions,
    parsedTransactions,
    totalPages,
    multisigAddress,
    TRANSACTIONS_PAGE_QUERY_KEY,
  };
}
