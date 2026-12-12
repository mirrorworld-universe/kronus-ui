<script setup lang="ts">
import { createAssociatedTokenAccountInstruction, createTransferCheckedInstruction, getAssociatedTokenAddress, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { useWallet } from "solana-wallets-vue";
import type { IVault } from "~/types/squads";
import { TransactionType, TransferAssetType, TransferType } from "~/utils/schemas";
import { useAccountBalancesData } from "~/composables/queries/useVaultBalances";
import { describeValue } from "~/utils/token-balances";

const router = useRouter();
const route = useRoute();
const genesisVault = computed(() => route.params?.genesis_vault as unknown as string);
const toast = useToast();
const wallet = useWallet();
const { isMultisigMember, userCanPropose } = await useAuthorize();

const props = defineProps<{
  multisigAddress: string;
}>();

const isAuthorized = computed(() => isMultisigMember.value && userCanPropose.value);

const open = ref(false);

emitter.on("send:close", () => {
  open.value = false;
});

defineShortcuts({
  s: () => {
    if (!isAuthorized.value) return;
    open.value = !open.value;
  }
});

// const route = useRoute();

const { network } = useConnection();

const VAULTS_QUERY_KEY = computed(() => keys.vaults(props.multisigAddress, network.value));

const { data } = useNuxtData<IVault[]>(VAULTS_QUERY_KEY.value);

const vaults = computed(() => (data.value || []).map(vault => ({
  label: vault.name,
  value: vault.publicKey,
  vault_index: vault.vaultIndex,
  balance: 0,
})).sort((a, b) => a.vault_index - b.vault_index));

const sendingItems = computed(() => vaults.value.map((vault) => {
  const vaultTokens = useNuxtData<FormattedTokenBalanceWithPrice[]>(keys.tokenBalances(vault.value, network.value))?.data.value || [];
  return {
    ...vault,
    tokens: vaultTokens,
    truncatedVaultAddress: truncateMiddle(vault.value),
    vaultTokensValue: describeValue(vaultTokens).label,
  };
}));

const sendingValue = ref(sendingItems.value[0]);

const sendingVaultTokensList = computed(() => (sendingValue.value?.tokens || []).map(token => ({
  ...token,
  label: token.symbol,
  value: token.mint
})));
const sendingVaultTokenValue = ref(sendingVaultTokensList.value[0]);

const amountHelperText = computed(() => sendingVaultTokenValue.value
  ? `Balance: ${tokenAmountFormatter.format(sendingVaultTokenValue.value.uiAmount)} ${sendingVaultTokenValue.value.symbol}`
  : undefined);

watchEffect(() => {
  (vaults.value || []).forEach((vault) => {
    useAccountBalancesData(vault.value, network.value);
  });
});

const sendTokenData = reactive({
  receipientAddress: "",
  amount: 0,
  note: ""
});

// Checks shown under the fields; "Propose transfer" stays off until they pass.
const recipientError = computed(() => {
  const to = sendTokenData.receipientAddress.trim();
  if (!to) return undefined;
  try {
    if (new PublicKey(to).toBase58() !== to) throw new Error("not canonical");
  } catch {
    return "That isn't a valid Sonic SVM address.";
  }
  if (to === sendingValue.value?.value) return "That's the account you're sending from.";
  return undefined;
});

const amountError = computed(() => {
  const token = sendingVaultTokenValue.value;
  if (!token || sendTokenData.amount === null || String(sendTokenData.amount).trim() === "" || Number(sendTokenData.amount) === 0) return undefined;
  let units: bigint;
  try {
    units = toBaseUnits(sendTokenData.amount, token.decimals);
  } catch (error: any) {
    return error.message as string;
  }
  if (/^\d+$/.test(token.amount) && units > BigInt(token.amount)) return `That's more than the account holds (${tokenAmountFormatter.format(token.uiAmount)} ${token.symbol}).`;
  return undefined;
});

const canInitiate = computed(() =>
  !!sendTokenData.receipientAddress.trim() && Number(sendTokenData.amount) > 0 && !recipientError.value && !amountError.value);

const sendTokenPayload = computed(() => ({
  fromAddress: sendingValue.value!.value,
  receipientAddress: sendTokenData.receipientAddress,
  amount: sendTokenData.amount,
  note: sendTokenData.note,
  token: sendingVaultTokenValue
}));

emitter.on("send:open", async ({ vaultAccount, tokenSymbol }) => {
  if (!isAuthorized.value) return;

  const targetSendingVault = sendingItems.value.find(item => item.value === vaultAccount);
  if (targetSendingVault) {
    sendingValue.value = targetSendingVault;
  }

  const targetSendingVaultToken = sendingVaultTokensList.value.find(item => item.symbol === tokenSymbol);
  if (targetSendingVaultToken) {
    sendingVaultTokenValue.value = targetSendingVaultToken;
  }

  await nextTick();

  open.value = true;
});

const pending = ref(false);
async function proposeSendTokenTransaction() {
  const connection = connectionManager.getCurrentConnection();
  pending.value = true;
  try {
    if (!wallet.publicKey.value) throw new Error("Wallet not connected. Please connect your wallet and try again");
    if (!sendingValue.value) throw new Error("Sending vault not selected. Please try again.");
    if (!sendTokenPayload.value) throw new Error("Token not selected. Please try again.");
    if (!sendingVaultTokenValue.value || !sendTokenPayload.value?.token?.value) throw new Error("Sending vault not selected. Please try again.");

    // Build Transaction Data
    const tx = new Transaction();

    const proposerPublicKey = wallet.publicKey;
    const sendingVaultPublicKey = new PublicKey(sendingValue.value.value);
    const receipientPublicKey = new PublicKey(sendTokenPayload.value.receipientAddress);
    const selectedVaultIndex = sendingValue.value.vault_index;

    const isSOL = sendTokenPayload.value.token.value.symbol === "SOL";

    let tokenMint: PublicKey;
    let amountToSend: bigint;

    if (isSOL) {
      // Exact integer conversion: amount * 1e9 in floating point can be off by a lamport.
      const lamportsToSend = toBaseUnits(sendTokenPayload.value.amount, 9);
      console.log("lamportsToSend", {
        amount: sendTokenPayload.value.amount,
        lamportsToSend
      });
      const transferSOLInstruction = SystemProgram.transfer({
        fromPubkey: sendingVaultPublicKey,
        toPubkey: receipientPublicKey,
        lamports: lamportsToSend
      });

      tx.add(transferSOLInstruction);
    } else {
      const tokenDecimals = sendTokenPayload.value.token.value.decimals;
      tokenMint = new PublicKey(sendTokenPayload.value.token.value.mint);
      amountToSend = toBaseUnits(sendTokenPayload.value.amount, tokenDecimals);
      const tokenProgram = sendTokenPayload.value.token.value.tokenProgram === "Token-2022 Program" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

      // Get the associated token account address for the source (vault)
      const sourceTokenAccount = await getAssociatedTokenAddress(
        tokenMint,
        new PublicKey(sendingVaultPublicKey),
        // Need to allow the owner off-curve since
        // we are transferring from a Vault PDA
        true,
        tokenProgram
      );

      // Get the associated token account address for the recipient
      const destinationTokenAccount = await getAssociatedTokenAddress(
        tokenMint,
        receipientPublicKey,
        // Need to allow the owner off-curve since
        // we may be transferring to a Vault PDA
        true,
        tokenProgram
      );

      // Check if the receiving ATA exists. if not include a create ATA instruction before the transfer
      // instruction.
      const destinationAccountInfo = await connection.getAccountInfo(
        destinationTokenAccount
      );

      if (!destinationAccountInfo) {
        const createATAInstruction = createAssociatedTokenAccountInstruction(
          new PublicKey(sendingVaultPublicKey), // payer
          destinationTokenAccount, // ata
          receipientPublicKey, // owner
          tokenMint, // mint
          tokenProgram
        );
        tx.add(createATAInstruction);
      }

      // TransferChecked names the mint and decimals in the instruction, so the amount and token are
      // readable from the transaction itself (and checked before anyone signs). Token-2022 needs it.
      const SPLTokenTransferInstruction = createTransferCheckedInstruction(
        sourceTokenAccount, // Source token account
        tokenMint, // Mint
        destinationTokenAccount, // Destination token account
        new PublicKey(sendingVaultPublicKey), // Owner of source token account
        amountToSend,
        tokenDecimals,
        [], // Additional signers
        tokenProgram
      );

      tx.add(SPLTokenTransferInstruction);
    }

    const isInternalTransfer = vaults.value.find(vault => vault.value === sendTokenPayload.value.receipientAddress);

    const metadata: CreateTransactionMetadata = {
      type: TransactionType.Send,
      assetType: isSOL ? TransferAssetType.SOL : TransferAssetType.SPL,
      transferType: isInternalTransfer ? TransferType.VaultToVault : TransferType.VaultToExternal,
      description: sendTokenPayload.value.note,
      amount: sendTokenPayload.value.amount,
      tokenMint: sendTokenPayload.value.token.value.mint
    };

    const result = await createSquadsVaultTransaction(
      tx,
      props.multisigAddress,
      selectedVaultIndex,
      proposerPublicKey.value!,
      wallet,
      toast,
      metadata
    );

    if (result) {
      emitter.emit("transactions:refresh");
      console.log("successfully proposed transaction");
      await router.push(`/squads/${genesisVault.value}/transactions?network=${network.value}`);
      open.value = false;
    }
  } catch (error: any) {
    console.error(error);
    // The proposal's progress toast stays open until it finishes; close it, keep the error.
    toast.clear();
    toast.add({
      title: "Couldn't propose the transfer",
      color: "error",
      description: error.message
    });
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Send"
    :ui="{ footer: 'justify-end' }"
  >
    <template #body>
      <div class="flex flex-col gap-3 w-full">
        <!-- Send Type -->
        <!-- Sonic SVM address -->

        <UModal title="Send to a Sonic SVM address" :ui="{ footer: 'justify-end' }">
          <UCard variant="soft">
            <div class="flex items-start justify-start gap-3 text-ui-highlighted">
              <UIcon name="i-lucide-arrow-up-right" class="size-6" />
              <div class="flex flex-col gap-1 justify-start items-start">
                <div>Send to a wallet</div>
                <div class="text-(--ui-text-muted) text-xs">
                  Send to a Sonic SVM address
                </div>
              </div>
            </div>
          </UCard>

          <template #body>
            <div class="flex flex-col justify-start items-start gap-6 w-full">
              <UFormField
                label="From"
                class="w-full"
                size="lg"
                required
              >
                <USelectMenu v-model="sendingValue" :items="sendingItems" class="w-full">
                  <template #item-label="{ item }">
                    <div class="flex flex-col gap-1 w-full">
                      <div class="text-ui(--ui-text-highlighted)">
                        {{ item.label }} • {{ item.vaultTokensValue }}
                      </div>
                      <div class="text-(--ui-text-muted) text-xs">
                        {{ item.truncatedVaultAddress }}
                      </div>
                    </div>
                  </template>
                </USelectMenu>
              </UFormField>
              <UFormField
                label="Recipient"
                class="w-full"
                size="lg"
                :error="recipientError"
                required
              >
                <div class="flex w-full items-center gap-3">
                  <span class="flex size-8 shrink-0 items-center justify-center">
                    <KeySeal v-if="isBase58Address(sendTokenData.receipientAddress.trim())" :address="sendTokenData.receipientAddress.trim()" :size="30" />
                    <span v-else class="size-7 rounded-full border border-dashed border-accented" />
                  </span>
                  <UInput
                    v-model="sendTokenData.receipientAddress"
                    class="w-full"
                    placeholder="Paste the recipient's address"
                    :ui="{ base: 'key-text' }"
                  />
                </div>
                <template #help>
                  <p class="flex items-start gap-1.5 text-xs text-warning">
                    <UIcon name="i-lucide-info" class="size-4 shrink-0" />
                    Some exchanges don't recognise transfers from a Squads multisig. If you're sending to an exchange, send a small test amount first.
                  </p>
                </template>
              </UFormField>
              <USeparator />
              <UFormField
                label="Amount"
                class="w-full"
                size="lg"
                :help="amountHelperText"
                :error="amountError"
                required
              >
                <UFieldGroup class="w-full" size="xl">
                  <UInput
                    v-model="sendTokenData.amount"
                    placeholder="Amount"
                    class="w-full"
                    size="xl"
                    type="number"
                  />
                  <USelectMenu v-model="sendingVaultTokenValue" :items="sendingVaultTokensList" class="w-40 shrink-0">
                    <template #default="{ modelValue }">
                      <div v-if="modelValue" class="flex min-w-0 items-center gap-2">
                        <UAvatar size="xs" :alt="modelValue.symbol" :src="modelValue.symbol === 'SOL' ? '/sol.png' : modelValue.metadata?.image!" />
                        <span class="truncate">{{ modelValue.symbol }}</span>
                      </div>
                    </template>
                    <template #item-leading="{ item }">
                      <UAvatar size="sm" :alt="item.symbol" :src="item.symbol === 'SOL' ? '/sol.png' : item.metadata?.image!" />
                    </template>
                    <template #item-label="{ item }">
                      <span>{{ item.symbol }}</span>
                    </template>
                  </USelectMenu>
                </UFieldGroup>
              </UFormField>

              <UFormField
                label="Note"
                class="w-full"
                help="Saved on chain with the proposal, so anyone can read it."
              >
                <UTextarea
                  v-model="sendTokenData.note"
                  class="w-full"
                  placeholder="What it's for"
                />
              </UFormField>
            </div>
          </template>
          <template #footer>
            <UButton
              label="Propose transfer"
              size="lg"
              :loading="pending"
              :disabled="pending || !canInitiate"
              @click="proposeSendTokenTransaction"
            />
          </template>
        </UModal>

        <!-- Transfer between vaults -->
        <!-- <UCard variant="soft">
          <div class="flex items-start justify-start gap-3 text-ui-highlighted">
            <UIcon name="i-lucide-arrow-left-right" class="size-6" />
            <div class="flex flex-col gap-1 justify-start items-start">
              <div>Transfer between vault accounts</div>
              <div class="text-(--ui-text-muted) text-xs">
                Move funds between accounts inside your Multisig / Squad
              </div>
            </div>
          </div>
        </UCard> -->
      </div>
    </template>
  </UModal>
</template>
