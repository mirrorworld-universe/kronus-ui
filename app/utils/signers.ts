import { PublicKey } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import type { ApiMessageAccount } from "./backend";
import { SQUADS_V4_PROGRAM_ID } from "./constants";

// Squads signs a vault transaction's inner instructions for the vault (and for ephemeral signers,
// which are off-curve addresses). Any other wallet the message lists as a signer has to sign the
// execute transaction as well. Older proposal tools put the proposer there, so only that wallet
// can execute those transactions; this app signs with one wallet and can't collect a second signature.

const isWallet = (address: string) => {
  try {
    return PublicKey.isOnCurve(new PublicKey(address).toBytes());
  } catch {
    return false;
  }
};

/** Wallets, besides the vault, that the index's copy of a vault transaction lists as signers. */
export function extraSignerAddresses(accounts: ApiMessageAccount[], vaultAddress: string | null): string[] {
  const found = accounts
    .filter(a => a.signer && a.address && a.address !== vaultAddress && isWallet(a.address))
    .map(a => a.address as string);
  return [...new Set(found)];
}

/** The same, read from the transaction account on chain (what Execute will actually run). */
export function extraSignersOnChain(tx: multisig.accounts.VaultTransaction, multisigPda: string): string[] {
  const [vault] = multisig.getVaultPda({ multisigPda: new PublicKey(multisigPda), index: tx.vaultIndex, programId: SQUADS_V4_PROGRAM_ID });
  return tx.message.accountKeys
    .slice(0, tx.message.numSigners)
    .filter(k => !k.equals(vault))
    .map(k => k.toBase58())
    .filter(isWallet);
}

/** Why `member` can't execute a transaction with these extra signers, or null when it can. */
export function executeBlocker(extra: string[], member: string): string | null {
  const others = extra.filter(a => a !== member);
  if (!others.length) return null;
  if (extra.length === 1) {
    return `Executing this also needs a signature from ${others[0]}: the transaction lists that wallet as a signer besides the vault. `
      + "Execute it from that wallet if it's a member who can execute, or propose it again without it.";
  }
  return `Executing this needs signatures from ${extra.join(", ")}: the transaction lists those wallets as signers besides the vault, `
    + "and this app signs with one wallet. Propose it again without them.";
}

/** For the details view: who can execute, when the transaction lists extra signers. */
export function executeNote(extra: string[], you: string | null | undefined): string | null {
  if (!extra.length) return null;
  if (extra.length > 1) {
    return `This app can't execute it: the transaction lists ${extra.length} wallets as signers besides the vault (${extra.join(", ")}), and each would have to sign.`;
  }
  return extra[0] === you
    ? "Only you can execute this: the transaction lists your wallet as a signer besides the vault."
    : `Only ${extra[0]} can execute this: the transaction lists that wallet as a signer besides the vault, so its signature is needed too.`;
}
