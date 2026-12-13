<script setup lang="ts">
import WalletConnectButton from "~/components/WalletConnectButton.vue";
import { kronusApi, toIMultisig } from "~/utils/backend";
import { browserStorage, homeDestination, readLastVault } from "~/utils/home-route";

defineRouteRules({
  ssr: false
});

const { walletAddress, connected } = useWalletConnection();

const { network, setNetwork } = useConnection();

const router = useRouter();
const route = useRoute();

if (!route.query.network) {
  router.replace(`/?network=mainnet`);
}

// A remembered wallet reconnects a moment after the page loads, so this page waits for the connected
// wallet's own list of multisigs before it picks where to go. Picking earlier, from a list loaded
// before the wallet connected, sent members to the create page.
const loadFailed = ref(false);
let attempt = 0;

async function openHome() {
  const current = ++attempt;
  loadFailed.value = false;
  const address = walletAddress.value;
  const net = network.value;
  if (!connected.value || !address) return;
  try {
    const multisigs = (await kronusApi.multisigsByMember(net, address)).map(toIMultisig);
    if (current !== attempt) return; // the wallet or the network changed meanwhile
    // Replace, not push: Back shouldn't land here only to be sent forward again.
    await router.replace(homeDestination(multisigs, net, readLastVault(browserStorage(), net, address)));
  } catch (error) {
    if (current !== attempt) return;
    console.error("Couldn't load this wallet's multisigs", error);
    loadFailed.value = true;
  }
}

// One load per connected wallet and network (the connected flag and the address can change in separate steps).
const homeKey = computed(() => (connected.value && walletAddress.value ? `${walletAddress.value}:${network.value}` : ""));
watch(homeKey, openHome, { immediate: true });
// Leaving the page before the list arrives cancels the redirect.
onBeforeUnmount(() => attempt++);

// Watch for network changes and update the connection manager
watch(network, (newNetwork) => {
  if (newNetwork) {
    setNetwork(newNetwork);
    router.push(`/?network=${newNetwork}`);
    // console.log("Network changed to", newNetwork);
    // console.log("Connection established to", connectionManager.getCurrentConnection().rpcEndpoint);
  }
});
</script>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <UDashboardNavbar title="Home" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <WalletConnectButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <!-- The layout shows this page only to a connected wallet; until then it shows the connect screen. -->
      <UCard v-if="loadFailed">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p>Kronus couldn't load this wallet's multisigs.</p>
          <UButton
            label="Try again"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="outline"
            @click="openHome"
          />
        </div>
      </UCard>
      <p v-else class="flex items-center gap-2 text-sm text-muted" role="status">
        <UIcon name="i-lucide-loader-circle" class="size-4 motion-safe:animate-spin" />
        Loading your multisigs…
      </p>
    </template>
  </UDashboardPanel>
</template>
