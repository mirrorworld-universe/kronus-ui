import { z } from "zod";
import { PublicKey } from "@solana/web3.js";

/** A base58 Solana address (any 32-byte public key, on or off the curve). */
export const solanaPublicKey = z.string().trim().refine((val) => {
  try {
    new PublicKey(val);
    return true;
  } catch {
    return false;
  }
}, "Not a valid Solana address");

export enum TransactionType {
  Send = "Send",
  Arbitrary = "Arbitrary",
  /** A config transaction: members, threshold, time lock, spending limits. */
  Settings = "Settings",
  Batch = "Batch",
}
export enum TransferType {
  VaultToExternal = "VaultToExternal",
  VaultToVault = "VaultToVault",
}
export enum TransferAssetType {
  SOL = "SOL",
  SPL = "SPL",
}

/** What a proposed transaction is, as the send dialog describes it. */
export const createTransactionSchema = z.object({
  multisig_id: solanaPublicKey,
  transaction_pda: solanaPublicKey,
  vault_index: z.number().int().min(0),
  vault_account: solanaPublicKey,
  metadata: z.object({
    type: z.enum(TransactionType),
    description: z.string().optional(),
    transferType: z.enum(TransferType).optional(),
    assetType: z.enum(TransferAssetType).optional(),
    amount: z.number(),
    tokenMint: solanaPublicKey,
  }),
});
