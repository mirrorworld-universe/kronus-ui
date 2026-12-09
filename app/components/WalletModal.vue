<script setup lang="ts">
import { useWalletConnection } from "~/composables/useWalletConnection";

// The one wallet picker. Each wallet is a real button, so it works from the keyboard; installed
// wallets come first.
const { isModalOpen, openModal, availableWallets, connectWallet } = useWalletConnection();

const open = () => openModal();
onMounted(() => emitter.on("connect-wallet:open", open));
onBeforeUnmount(() => emitter.off("connect-wallet:open", open));

const wallets = computed(() => [...availableWallets.value].sort((a, b) => Number(b.detected) - Number(a.detected)));
</script>

<template>
  <UModal
    v-model:open="isModalOpen"
    title="Connect a wallet"
    description="Kronus uses your wallet's address to find your multisigs. Your wallet asks before every signature: votes, proposals, executions and account names."
    :ui="{ content: 'max-w-md' }"
  >
    <template #body>
      <ul class="space-y-2">
        <li v-for="wallet in wallets" :key="wallet.name">
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-lg bg-default px-3 py-2.5 text-start ring ring-default transition-colors hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            @click="connectWallet(wallet.name)"
          >
            <img
              v-if="wallet.icon"
              :src="wallet.icon"
              alt=""
              class="size-7 rounded-md"
            >
            <span v-else class="size-7 rounded-md bg-elevated" />
            <span class="flex-1 font-medium text-highlighted">{{ wallet.name }}</span>
            <span class="text-xs" :class="wallet.detected ? 'text-primary' : 'text-dimmed'">
              {{ wallet.detected ? "Installed" : "Not installed" }}
            </span>
          </button>
        </li>
      </ul>
    </template>
  </UModal>
</template>
