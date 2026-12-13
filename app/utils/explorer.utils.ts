import { connectionManager } from "~/utils/connection.manager";
import type { Network } from "~/utils/constants";

// The Sonic SVM explorer. explorer.sonic.game redirects to explorer.sonicsvm.org and keeps the path and
// query; without ?cluster= it shows mainnet, so testnet links need theirs.
const EXPLORER = "https://explorer.sonic.game";
const CLUSTERS: Record<Network, string> = { mainnet: "mainnet-alpha", testnet: "testnet.v1" };

/** Explorer page for an address or a transaction signature, on the selected network by default. */
export function explorerUrl(kind: "address" | "tx", id: string, network: Network = connectionManager.getNetwork()) {
  return `${EXPLORER}/${kind}/${id}?cluster=${CLUSTERS[network] ?? CLUSTERS.mainnet}`;
}

export function createSolanaExplorerUrl(publicKey: string, network?: Network): string {
  return explorerUrl("address", publicKey, network);
}
