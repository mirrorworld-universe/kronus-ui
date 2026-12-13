/**
 * Where the home page sends a connected wallet.
 *
 * The API lists a member's multisigs in no particular order, so the home page picks one itself: the
 * multisig this wallet last opened on this device, if it's still a member; otherwise the busiest one
 * (most proposals waiting, then most transactions). A wallet with no multisigs goes to the create page.
 */
import type { IMultisig } from "~/types/squads";
import type { Network } from "./constants";

type Candidate = Pick<IMultisig, "firstVault" | "openProposals" | "transactionIndex">;

export function pickHomeMultisig<T extends Candidate>(multisigs: readonly T[], lastVault?: string | null): T | undefined {
  const last = lastVault ? multisigs.find(m => m.firstVault === lastVault) : undefined;
  if (last) return last;
  // Array.prototype.sort is stable, so ties keep the API's order.
  return [...multisigs].sort((a, b) => b.openProposals - a.openProposals || b.transactionIndex - a.transactionIndex)[0];
}

export function homeDestination(multisigs: readonly Candidate[], network: Network, lastVault?: string | null): string {
  const multisig = pickHomeMultisig(multisigs, lastVault);
  return multisig ? `/squads/${multisig.firstVault}/home?network=${network}` : `/create?network=${network}`;
}

const lastVaultKey = (network: Network, wallet: string) => `kronus:last-vault:${network}:${wallet}`;

/** localStorage, or undefined where the browser blocks it (reading the property itself can throw). */
export function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** The multisig (by its first vault) this wallet last opened on this device. Storage can be blocked, so failures read as none. */
export function readLastVault(storage: Pick<Storage, "getItem"> | undefined, network: Network, wallet: string): string | null {
  try {
    return storage?.getItem(lastVaultKey(network, wallet)) ?? null;
  } catch {
    return null;
  }
}

export function rememberLastVault(storage: Pick<Storage, "setItem"> | undefined, network: Network, wallet: string, vault: string) {
  try {
    storage?.setItem(lastVaultKey(network, wallet), vault);
  } catch {
    // Full or blocked storage: the home page falls back to the busiest multisig.
  }
}
