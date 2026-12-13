import { formatDistanceToNow } from "date-fns";
import type { ApiTransaction } from "~/utils/backend";

type ParsedTransaction = {
  transactionPda: string;
  createdBy: string;
  multisigAccount: string;
  createdAt?: string;
  executedAt?: string;
  createdAgo?: string;
  executedAgo?: string;
  transactionLink: string;
  status: string;
  approvals: number;
  rejections: number;
  votes: {
    approved: string[];
    rejected: string[];
    cancelled: string[];
  };
};

const ago = (d: Date) => formatDistanceToNow(d, { addSuffix: true });

/**
 * Summary fields for one row. Works when the proposal or transaction account is gone (closed, or a
 * config/batch transaction): times and authors then come from the backend's history.
 */
export function classifyAndExtractTransaction(
  tx: any,
): ParsedTransaction {
  const backend: ApiTransaction | undefined = tx.__backend;
  const proposal = tx.proposal ?? null;
  const status: string = proposal?.status.__kind ?? tx.__status ?? "None";
  const statusTime = proposal ? Number(proposal.status.timestamp.toNumber()) * 1000 : 0;

  const created = backend?.created?.blockTime ? new Date(backend.created.blockTime) : statusTime > 0 ? new Date(statusTime) : null;
  const executed = backend?.executed?.blockTime
    ? new Date(backend.executed.blockTime)
    : status === "Executed" && statusTime > 0 ? new Date(statusTime) : null;

  const signature = backend?.created?.signature;
  return {
    transactionPda: tx.transactionPda,
    createdBy: tx.transaction?.creator.toBase58() ?? backend?.transaction?.creator ?? backend?.created?.by ?? "",
    multisigAccount: tx.transaction?.multisig.toBase58() ?? proposal?.multisig.toBase58() ?? "",
    createdAt: created?.toISOString(),
    executedAt: executed?.toISOString(),
    createdAgo: created ? ago(created) : undefined,
    executedAgo: executed ? ago(executed) : undefined,
    transactionLink: signature ? explorerUrl("tx", signature) : explorerUrl("address", tx.transactionPda),
    status,
    approvals: proposal?.approved.length ?? backend?.proposal?.approved.length ?? 0,
    rejections: proposal?.rejected.length ?? backend?.proposal?.rejected.length ?? 0,
    votes: {
      approved: proposal?.approved.map((key: any) => key.toBase58()) ?? backend?.proposal?.approved ?? [],
      rejected: proposal?.rejected.map((key: any) => key.toBase58()) ?? backend?.proposal?.rejected ?? [],
      cancelled: proposal?.cancelled.map((key: any) => key.toBase58()) ?? backend?.proposal?.cancelled ?? [],
    }
  };
}
