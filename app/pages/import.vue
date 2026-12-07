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

const items = ref<StepperItem[]>([
  {
    // title: "Address",
    description: "Searching the network for your Multisig.",
    icon: "i-lucide-search"
  },
  {
    // title: "Shipping",
    description: "Querying for funded vaults. Max (10)",
    icon: "i-lucide-vault"
  },
  {
    // title: "Checkout",
    description: "Indexing accounts",
    icon: "oui:index-edit"
  },
  {
    // title: "Checkout",
    description: "Finished!",
    icon: "i-lucide-check-check"
  }
]);

const stepper = useTemplateRef("stepper");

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
  try {
    isLoading.value = true;

    if (multisigAddress.value.trim() === "") throw new Error("Multisig Address is empty");

    const connection = connectionManager.getCurrentConnection();
    let multisigAccount;
    try {
      multisigAccount = await Multisig.fromAccountAddress(
        connection,
        new PublicKey(multisigAddress.value)
      );
    } catch (error) {
      console.error("Failed to fetch multisig account:", error, `on ${network.value}`);
      throw new Error(`Unable to find Multisig account at ${multisigAddress.value} on ${network.value}. Please verify the multisig address is correct.`, { cause: error });
    }

    if (!multisigAccount) throw new Error("Multisig account not found. Please ensure that the address is a Multisig PDA");

    stepper.value?.next();

    const account = multisigAccount.pretty();

    if (!walletAddress.value) throw new Error("Wallet not connected.");

    // Ensure that member is connection
    const isMember = account.members.map(keys => keys.key.toBase58()).includes(walletAddress.value);

    if (!isMember) throw new Error(`The connected wallet isn't a member of multisig ${multisigAddress.value}. Connect a member wallet to import it.`);

    const multisigPda = new PublicKey(multisigAddress.value);

    // The backend indexes every multisig on chain. Have it re-read this one now (it also picks up
    // vaults 1-10 that hold SOL but haven't been used in a transaction yet).
    stepper.value?.next();
    await kronusApi.refresh(network.value, multisigPda.toBase58());
    const imported = await kronusApi.multisig(network.value, multisigPda.toBase58());

    // The name is an off-chain label: the wallet signs a plain message (not a transaction).
    stepper.value?.next();
    if (multisigName.value.trim()) {
      try {
        await kronusLabels.setProfile(network.value, imported.address, multisigName.value.trim(), imported.description);
      } catch (error) {
        toast.add({ title: "Imported; the name wasn't saved", description: apiErrorMessage(error), color: "warning" });
      }
    }

    stepper.value?.next();
    const firstVaultPublicKey = imported.vaults.find(v => v.index === 0)?.address
      ?? multisig.getVaultPda({ index: 0, multisigPda, programId: SQUADS_V4_PROGRAM_ID })[0].toBase58();
    console.log("Imported Multisig Successfully", imported.address);

    toast.add({
      description: `Successfully imported your multisig!`,
      actions: [{
        icon: "i-lucide-eye",
        label: "Go to vault",
        color: "success",
        variant: "outline",
        onClick: (e) => {
          e?.stopPropagation();
          navigator.clipboard.writeText(multisigPda.toBase58());
          router.push(`/squads/${firstVaultPublicKey}/treasury?network=${network.value}`);
        }
      }]
    });

    importedMultisigData.value = { ...imported, firstVault: firstVaultPublicKey };
  } catch (error: any) {
    console.error("Failed to store multisig data:", error);
    toast.add({
      description: error.message,
      color: "error"
    });
  } finally {
    isLoading.value = false;
  }
}
</script>

<template>
  <UDashboardPanel id="import">
    <template #header>
      <UDashboardNavbar title="Import A Multisig" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <WalletConnectButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="flex flex-col gap-8 h-full px-4 pt-8 pb-16 justify-start items-center sm:gap-12">
        <UCard class="min-w-lg">
          <template #header>
            <h3 class="font-semibold text-lg">
              Import Your Multisig to Kronus
            </h3>
          </template>

          <div class="flex flex-col gap-4 items-start justify-start min-w-sm w-full">
            <UFormField class="w-full" label="Multisig Address" required>
              <UInput
                v-model="multisigAddress"
                class="w-full"
                size="lg"
                placeholder="Enter your multisig public key"
              />
            </UFormField>
            <UFormField class="w-full" label="Network" required>
              <USelect
                v-model="network"
                :items="networkOptions.map(option => option.value)"
                placeholder="Select network"
                class="w-full"
              />
            </UFormField>
            <UFormField class="w-full" label="Name" hint="Optional">
              <UInput
                v-model="multisigName"
                class="w-full"
                size="lg"
                placeholder="A name the members will see (needs a signed message)"
              />
            </UFormField>

            <UButton :disabled="isDone" :loading="isLoading" @click="importMultisig">
              Import Multisig
            </UButton>
          </div>

          <template #footer>
            <div class="flex flex-col gap-4 items-start justify-start min-w-sm w-full">
              <UStepper
                ref="stepper"
                :default-value="-1"
                linear
                size="sm"
                orientation="vertical"
                :items="items"
                class="w-full"
              />

              <div class="flex justify-end items-center gap-3 w-full">
                <UButton
                  color="neutral"
                  variant="ghost"
                  :disabled="!isLoading"
                  :loading="isLoading"
                  @click="reset"
                >
                  Retry
                </UButton>
                <UButton color="neutral" :disabled="!importedMultisigData" @click="finish">
                  Finish
                </UButton>
              </div>
            </div>
          </template>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
