import {
  PublicKey,
  Transaction,
  TransactionMessage,
} from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import type { z } from "zod";
import { h } from "vue";
import { kronusApi } from "~/utils/backend";
import type { createTransactionSchema } from "~/utils/schemas";
import { UIcon } from "#components";

export type CreateTransactionMetadata = z.infer<
  typeof createTransactionSchema
>["metadata"];

export async function createSquadsVaultTransaction(
  tx: Transaction,
  multisigAddress: string,
  vaultIndex: number,
  creator: PublicKey,
  wallet: WalletStore,
  toast: ReturnType<typeof useToast>,
  metadata?: CreateTransactionMetadata
) {
  const multisigPda = new PublicKey(multisigAddress);
  const connection = connectionManager.getCurrentConnection();
  const { network } = useConnection();

  const TOASTS: string[] = [];

  function addToToasts(toastId: string | number, message: string) {
    TOASTS.push(message);
    toast.update(toastId, {
      color: "neutral",
      description: () =>
        h(
          "div",
          {
            class: "flex flex-col gap-2",
          },
          [
            TOASTS.map((text, index) => {
              const isLastToast = index + 1 >= TOASTS.length;
              return h(
                "div",
                {
                  class:
                    "flex gap-2 items-center justify-start text-base text-(--ui-text-highlighted)",
                },
                [
                  h(UIcon, {
                    name: isLastToast ? "i-lucide-loader-circle" : "i-lucide-check",
                    class: isLastToast ? "animate-spin" : undefined,
                    color: isLastToast ? "neutral" : "success",
                  }),
                  h("span", { class: "text-sm" }, text),
                ]
              );
            }),
          ]
        ),
    });
  }

  function finishAll(toastId: string | number, signature: string) {
    toast.update(toastId, {
      color: "success",
      description: () =>
        h(
          "div",
          {
            class: "flex flex-col gap-1",
          },
          [
            TOASTS.map((text) => {
              return h(
                "div",
                { class: "flex gap-2 items-center justify-start" },
                [
                  h(UIcon, { name: "i-lucide-check" }),
                  h("span", { class: "text-sm" }, text),
                ]
              );
            }),
          ]
        ),
      actions: [
        {
          icon: "i-lucide-link",
          label: "View",
          color: "success",
          variant: "soft",
          onClick: (e) => {
            e?.stopPropagation();
            window.open(explorerUrl("tx", signature));
          },
        },
      ],
    });
  }

  const [vaultPda] = multisig.getVaultPda({
    multisigPda: multisigPda,
    index: vaultIndex,
    programId: SQUADS_V4_PROGRAM_ID,
  });
  console.log("vaultPda: ", vaultPda.toBase58());

  let multisigInfo;
  try {
    multisigInfo = await multisig.accounts.Multisig.fromAccountAddress(
      connection,
      multisigPda
    );
  } catch (error) {
    console.error(
      "Failed to fetch multisig account:",
      error,
      `on ${network.value}`
    );
    toast.add({
      color: "error",
      title: "Error",
      description: `Unable to find Multisig account at ${multisigPda.toBase58()}. Please verify the multisig address is correct.`,
    });
    throw new Error(
      `Unable to find Multisig account at ${multisigPda.toBase58()} on ${
        network.value
      }`,
      { cause: error }
    );
  }

  const currentTransactionIndex = Number(multisigInfo.transactionIndex);
  const newTransactionIndex = BigInt(currentTransactionIndex + 1);

  const payerKey = vaultPda;

  console.log("Proposing Transaction To Vault Address", payerKey.toBase58());

  TOASTS.push("Proposing Transaction");

  const t = toast.add({
    close: false,
    color: "neutral",
    duration: Infinity,
    description: () =>
      h(
        "div",
        {
          class: "flex flex-col gap-1",
        },
        [
          h("div", { class: "flex gap-2 items-center justify-start" }, [
            h(UIcon, { name: "i-lucide-loader-circle", class: "animate-spin" }),
            h("span", { class: "text-sm" }, "Proposing Transaction"),
          ]),
        ]
      ),
  });

  // The vault, not the proposer, is the inner message's fee payer. The fee payer is always listed
  // as a signer, and every signer but the vault has to sign the execute transaction too: with the
  // proposer here, only the proposer could ever execute the transaction (see utils/signers).
  const transactionMessage = new TransactionMessage({
    payerKey,
    recentBlockhash: (await connection.getLatestBlockhash()).blockhash,
    instructions: tx.instructions,
  });

  const vaultTransactionCreateIx = multisig.instructions.vaultTransactionCreate(
    {
      multisigPda: multisigPda,
      transactionIndex: newTransactionIndex,
      creator,
      vaultIndex: vaultIndex,
      ephemeralSigners: 0,
      transactionMessage: transactionMessage,
      memo: metadata?.description || "",
      programId: SQUADS_V4_PROGRAM_ID,
    }
  );

  const [transactionPda] = multisig.getTransactionPda({
    multisigPda,
    index: newTransactionIndex,
    programId: SQUADS_V4_PROGRAM_ID,
  });

  const proposalCreateIx = multisig.instructions.proposalCreate({
    multisigPda: multisigPda,
    transactionIndex: BigInt(newTransactionIndex),
    creator: creator,
    isDraft: false,
    programId: SQUADS_V4_PROGRAM_ID,
  });

  const approveTransactionProposalInstruction
    = multisig.instructions.proposalApprove({
      multisigPda: multisigPda,
      transactionIndex: BigInt(newTransactionIndex),
      member: creator,
      programId: SQUADS_V4_PROGRAM_ID,
    });

  const transaction: Transaction = new Transaction();
  transaction.add(
    vaultTransactionCreateIx,
    proposalCreateIx,
    approveTransactionProposalInstruction
  );

  transaction.feePayer = creator;
  transaction.recentBlockhash = (
    await connection.getLatestBlockhash()
  ).blockhash;

  const signature = await signAndSendTransaction(
    connection,
    wallet,
    [],
    transaction,
    ({ status }) => {
      console.log("status", status);
      if (status === "created") {
        addToToasts(t.id, "Pending signature");
      } else if (status === "signed") {
        addToToasts(t.id, "Signed. Sending transaction ...");
      } else if (status === "sent") {
        addToToasts(t.id, "Confirming...");
      } else if (status === "confirmed") {
        addToToasts(t.id, "Done!");
      }
    }
  );

  finishAll(t.id, signature);

  setTimeout(() => {
    toast.remove(t.id);
  }, 3000);

  console.log("signature", signature);

  // Nothing to store off chain: the description is the transaction's on-chain memo, and the type,
  // amount and mint are read from its message. Ask the backend to index it now, not on its next pass.
  await kronusApi.refresh(network.value, multisigAddress, [Number(newTransactionIndex)]);

  return {
    signature,
    transactionPda: transactionPda.toBase58(),
    transactionIndex: Number(newTransactionIndex),
  };
}
