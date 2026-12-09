<script setup lang="ts">
import WalletModal from "./WalletModal.vue";
import { useWalletConnection } from "~/composables/useWalletConnection";

const {
  walletAddress,
  connected,
  // connectWallet,
  disconnectWallet,
  openModal,
  copyAddress
} = useWalletConnection();

const dropdownItems = [[
  {
    label: "Copy address",
    icon: "i-lucide-copy",
    onSelect: copyAddress
  },
  {
    label: "Change wallet",
    icon: "i-lucide-arrow-left-right",
    onSelect: openModal
  },
  {
    label: "Disconnect",
    icon: "i-lucide-power",
    onSelect: disconnectWallet
  }
]];
</script>

<template>
  <div>
    <UButton
      v-if="!connected"
      icon="i-lucide-wallet"
      label="Connect wallet"
      @click="openModal"
    />

    <UDropdownMenu
      v-else
      :items="dropdownItems"
      :content="{ align: 'end' }"
    >
      <UButton
        color="neutral"
        variant="outline"
        class="gap-2 ps-1.5"
        :aria-label="`Connected wallet ${walletAddress}`"
      >
        <AddressLabel v-if="walletAddress" :address="walletAddress" :seal="22" />
        <UIcon name="i-lucide-chevron-down" class="size-4 text-dimmed" />
      </UButton>
    </UDropdownMenu>

    <WalletModal />
  </div>
</template>
