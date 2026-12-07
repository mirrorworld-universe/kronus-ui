import type { PublicKey } from "@solana/web3.js";
import { Keypair, Transaction } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { apiErrorMessage, kronusApi, kronusLabels } from "~/utils/backend";

export async function createMultisig(
  wallet: WalletStore,
  creator: PublicKey,
  configAuthority: PublicKey | null,
  timeLock: number,
  members: multisig.types.Member[],
  threshold: number,
  rentCollector: PublicKey | null,
  name: string,
  description: string,
  memo: string
) {
  const { network } = useConnection();
  console.info("started createMultisig");

  if (!wallet.publicKey.value || !wallet.connected)
    throw new Error("Wallet not connected.");

  const createKeyPair = Keypair.generate();
  const createKey = createKeyPair.publicKey;
  const feePayer = wallet.publicKey.value;

  const [multisigPda] = multisig.getMultisigPda({
    createKey: createKey,
    programId: SQUADS_V4_PROGRAM_ID,
  });
  // Rent from closed transaction and proposal accounts goes back to the multisig's main account
  // unless the caller names another collector.
  const [firstVault] = multisig.getVaultPda({ index: 0, multisigPda, programId: SQUADS_V4_PROGRAM_ID });

  const multisigCreateV2Ix = multisig.instructions.multisigCreateV2({
    createKey: createKey,
    creator: creator,
    multisigPda: multisigPda,
    configAuthority: configAuthority,
    timeLock: timeLock,
    members: members,
    threshold: threshold,
    treasury: PROGRAM_TREASURY_ACCOUNT,
    rentCollector: rentCollector ?? firstVault,
    memo: memo,
    programId: SQUADS_V4_PROGRAM_ID,
  });

  const tx: Transaction = new Transaction();

  const connection = connectionManager.getCurrentConnection();

  const { blockhash } = await connection.getLatestBlockhash();
  tx.recentBlockhash = blockhash;
  tx.feePayer = feePayer;

  tx.add(multisigCreateV2Ix);
  const signers = [createKeyPair];

  const signature = await signAndSendTransaction(
    connection,
    wallet,
    signers,
    tx,
    ({ status }) => {
      if (status === "confirmed") {
        console.log("Successfully Created Squad Multisig: ", multisigPda.toBase58());
      }
    }
  );

  const multisigAddress = multisigPda.toBase58();
  // Have the backend read the new multisig now rather than on its next pass.
  await kronusApi.refresh(network.value, multisigAddress);

  // The name and description are an off-chain label. The wallet signs a plain message (not a
  // transaction); the backend accepts it from members only.
  let labelError: string | null = null;
  if (name.trim()) {
    try {
      await kronusLabels.setProfile(network.value, multisigAddress, name.trim(), description);
    } catch (error) {
      labelError = apiErrorMessage(error);
      console.warn("Multisig created, but its name wasn't saved:", error);
    }
  }

  return {
    signature,
    multisigAddress,
    firstVault: firstVault.toBase58(),
    labelError,
  };
}

export interface VaultInfo {
  address: PublicKey;
  authority: PublicKey;
  createTime: number;
  creator: PublicKey;
  name: string;
}

export async function listMultisigVaults(multisigAddress: PublicKey) {
  try {
    const vaultIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const vaultIndexPromises = vaultIndices.map((index) => {
      const [vaultAccount] = multisig.getVaultPda({
        index: index,
        multisigPda: multisigAddress,
        programId: SQUADS_V4_PROGRAM_ID,
      });
      return {
        vaultAccount,
        vaultIndex: index,
      };
    });
    const vaults = await Promise.all(vaultIndexPromises);
    return vaults;
  } catch (error) {
    console.error("Error fetching multisig vaults:", error);
    throw error;
  }
}

export type MemberRole = "Proposer" | "Voter" | "Executor";
export function memberToRoles(member: multisig.generated.Member): MemberRole[] {
  const roles: MemberRole[] = [];
  const mask = member.permissions.mask;

  if (mask & 1) roles.push("Proposer");
  if (mask & 2) roles.push("Voter");
  if (mask & 4) roles.push("Executor");
  // if (mask === 7) roles.push("Almighty");

  return roles;
}
