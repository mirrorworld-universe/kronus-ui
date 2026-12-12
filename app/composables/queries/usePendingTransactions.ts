import { kronusApi, toTransactionQueryResult } from "~/utils/backend";

/**
 * Proposals still open (draft, voting, or approved and not yet executed), newest first, as the
 * backend last read them. Each row keeps the API's record next to the metadata read from its message.
 */
export function usePendingTransactions(multisigAddress: MaybeRefOrGetter<string>) {
  const { network } = useConnection();
  return useAsyncData(
    () => `transactions:pending:${toValue(multisigAddress)}:${network.value}`,
    async () => {
      const address = toValue(multisigAddress);
      if (!address) return [];
      const rows = await kronusApi.transactions(network.value, address, { status: "pending", limit: 20, full: true });
      return rows.map((t) => {
        const { __metadata } = toTransactionQueryResult(address, t);
        return {
          index: t.index,
          status: t.proposal?.status ?? "None",
          approved: t.proposal?.approved.length ?? 0,
          rejected: t.proposal?.rejected.length ?? 0,
          timeLockEndsAt: t.timeLockEndsAt,
          createdAt: t.created?.blockTime ?? null,
          memo: __metadata.description ?? null,
          metadata: __metadata,
        };
      });
    },
    { default: () => [] },
  );
}
