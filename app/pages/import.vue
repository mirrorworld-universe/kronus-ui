<script setup lang="ts">
import { PublicKey } from "@solana/web3.js";
import type { StepperItem } from "@nuxt/ui";
import * as multisig from "@sqds/multisig";
import WalletConnectButton from "~/components/WalletConnectButton.vue";
import { useConnection } from "~/composables/useConnection";
import { apiErrorMessage, kronusApi, kronusLabels } from "~/utils/backend";
import { NETWORK_OPTIONS } from "~/utils/constants";

const { Multisig } = multisig.accounts;
defineRouteRules({
  ssr: false
});

definePageMeta({
  layout: "create"
});

const router = useRouter();

const route = useRoute();

const { network, setNetwork } = useConnection();
const networkOptions = ref(NETWORK_OPTIONS);

// use mainnet if no network is provided and force URL to update
if (!route.query.network) {
  router.push(`${route.path}?network=mainnet`);
}

if (route.query.network && route.query.network !== network.value) {
  setNetwork(route.query.network as Network);
}

const isLoading = ref(false);

const toast = useToast();

const items: StepperItem[] = [
  { description: "Find the multisig on chain", icon: "i-lucide-search" },
  { description: "Look for its funded accounts (up to 10)", icon: "i-lucide-vault" },
  { description: "Add its accounts to Kronus", icon: "i-lucide-list-plus" },
  { description: "Done", icon: "i-lucide-check-check" },
];

// The step in progress, -1 before an import starts (the steps before it show as done), and why the
// last attempt stopped. Each attempt starts again from the first step.
const step = ref(-1);
const failure = ref<string | null>(null);

const multisigAddress = ref("");
const multisigName = ref("");

const importedMultisigData = ref();

const { walletAddress } = useWalletConnection();

// Watch for network changes and update the connection manager
watch(network, (newNetwork) => {
  if (newNetwork) {
    setNetwork(newNetwork);
    router.push(`${route.path}?network=${newNetwork}`);
    // console.log("Network changed to", newNetwork);
    // console.log("Connection established to", connectionManager.getCurrentConnection().rpcEndpoint);
  }
});

const isDone = computed(() => !!importedMultisigData.value && !isLoading.value);

function reset() {
  step.value = -1;
  failure.value = null;
  importedMultisigData.value = undefined;
  multisigAddress.value = "";
  multisigName.value = "";
  isLoading.value = false;
}

function finish() {
  router.push(`/squads/${importedMultisigData.value.firstVault}/home?network=${network.value}`);
  reset();
}

async function importMultisig() {
  failure.value = null;
  step.value = 0;
  try {
    isLoading.value = true;

    const address = multisigAddress.value.trim();
    if (address === "") throw new Error("Enter the multisig's address.");

    const connection = connectionManager.getCurrentConnection();
    let multisigAccount;
    try {
      multisigAccount = await Multisig.fromAccountAddress(
        connection,
        new PublicKey(address)
      );
    } catch (error) {
      console.error("Failed to fetch multisig account:", error, `on ${network.value}`);
      throw new Error(`No multisig found at ${address} on Sonic ${network.value}. Check the address and the network.`, { cause: error });
    }

    if (!multisigAccount) throw new Error("No multisig found at that address. Use the multisig's own address, not one of its accounts.");

    const account = multisigAccount.pretty();

    if (!walletAddress.value) throw new Error("Connect a member's wallet first.");

    // Only a member can import it.
    const isMember = account.members.map(keys => keys.key.toBase58()).includes(walletAddress.value);

    if (!isMember) throw new Error(`The connected wallet isn't a member of multisig ${address}. Connect a member wallet to import it.`);

    const multisigPda = new PublicKey(address);

    // The backend indexes every multisig on chain. Have it re-read this one now (it also picks up
    // vaults 1-10 that hold SOL but haven't been used in a transaction yet).
    step.value = 1;
    await kronusApi.refresh(network.value, multisigPda.toBase58());
    const imported = await kronusApi.multisig(network.value, multisigPda.toBase58());

    // The name is an off-chain label: the wallet signs a plain message (not a transaction).
    step.value = 2;
    if (multisigName.value.trim()) {
      try {
        await kronusLabels.setProfile(network.value, imported.address, multisigName.value.trim(), imported.description);
      } catch (error) {
        toast.add({ title: "Imported; the name wasn't saved", description: apiErrorMessage(error), color: "warning" });
      }
    }

    step.value = 3;
    const firstVaultPublicKey = imported.vaults.find(v => v.index === 0)?.address
      ?? multisig.getVaultPda({ index: 0, multisigPda, programId: SQUADS_V4_PROGRAM_ID })[0].toBase58();
    console.log("Imported Multisig Successfully", imported.address);

    toast.add({ title: "Multisig imported", color: "success", icon: "i-lucide-check" });

    importedMultisigData.value = { ...imported, firstVault: firstVaultPublicKey };
  } catch (error: any) {
    console.error("Failed to import the multisig:", error);
    failure.value = error?.message ?? String(error);
  } finally {
    isLoading.value = false;
  }
}
</script>

<template>
  <UDashboardPanel id="import">
    <template #header>
      <UDashboardNavbar title="Import a multisig" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <WalletConnectButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-xl space-y-6 pt-2 pb-16">
        <header class="space-y-2">
          <h1 class="text-2xl font-semibold text-highlighted [font-stretch:112.5%]">
            Import a multisig
          </h1>
          <p class="text-muted">
            Add a Squads multisig that already exists on chain. Your connected wallet must be one of its members. Nothing is signed unless you give it a name.
          </p>
        </header>

        <div class="space-y-5 rounded-lg bg-default p-5 ring ring-default">
          <UFormField label="Multisig address" required>
            <div class="flex items-center gap-3">
              <span class="flex size-8 shrink-0 items-center justify-center">
                <KeySeal v-if="isBase58Address(multisigAddress.trim())" :address="multisigAddress.trim()" :size="30" />
                <span v-else class="size-7 rounded-full border border-dashed border-accented" />
              </span>
              <UInput
                v-model="multisigAddress"
                class="w-full"
                size="lg"
                placeholder="Paste its address"
                :ui="{ base: 'key-text' }"
              />
            </div>
          </UFormField>
          <UFormField label="Network" required>
            <USelect
              v-model="network"
              :items="networkOptions.map(option => ({ label: `Sonic ${option.value}`, value: option.value }))"
              value-key="value"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Name" hint="Optional: your wallet signs a message to set it">
            <UInput
              v-model="multisigName"
              class="w-full"
              placeholder="A name the members will see"
            />
          </UFormField>

          <div class="flex justify-end">
            <UButton
              label="Import multisig"
              :disabled="isDone"
              :loading="isLoading"
              @click="importMultisig"
            />
          </div>
        </div>

        <div v-if="step >= 0" class="space-y-4 rounded-lg bg-default p-5 ring ring-default">
          <UStepper
            v-model="step"
            disabled
            linear
            size="sm"
            orientation="vertical"
            :items="items"
            class="w-full"
          />

          <UAlert
            v-if="failure"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            title="The import stopped"
            :description="failure"
          />

          <div v-if="failure || isDone" class="flex items-center justify-end gap-2">
            <UButton
              v-if="failure"
              label="Try again"
              color="neutral"
              variant="outline"
              :loading="isLoading"
              @click="importMultisig"
            />
            <UButton v-if="isDone" label="Open the multisig" @click="finish" />
          </div>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
